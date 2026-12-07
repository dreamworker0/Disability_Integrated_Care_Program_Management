/**
 * anonymizeDeletedAuthUsers — 로그인 계정이 지워진 사용자의 users 문서를 익명화한다 (매일 03:30 KST).
 *
 * 예전에는 1세대 Auth 트리거 onUserDelete(firebase-functions/v1 auth.user().onDelete)가 계정 삭제
 * 즉시 같은 일을 했다. 1세대 함수는 nodejs24 런타임을 지원하지 않고 런타임은 코드베이스 단위로
 * 정해지므로, Functions 전체를 Node 24 로 올리면서(2026-12-08) 2세대 예약 함수로 바꿨다.
 * 2세대에는 계정 삭제 트리거가 없다(blocking 함수는 생성·로그인만 있다).
 *
 * 무엇을 덮는가: 코드 안의 유일한 계정 삭제 경로인 기관 영구 삭제(utils/purgeOrganization)는 users
 * 문서까지 직접 지우므로 이 함수가 필요 없다. 이 함수는 **Firebase 콘솔에서 계정을 직접 지운 경우**를
 * 위한 것이며, 그 경우 익명화가 최대 하루 늦어진다.
 *
 * 안전장치: 한 번에 MAX_ANONYMIZE_PER_RUN 건을 넘는 계정이 "없음"으로 나오면 아무것도 바꾸지 않고
 * ERROR(→ Sentry·Discord)만 남긴다 — 다른 프로젝트 자격 증명·Auth 장애 등으로 멀쩡한 사용자를 대량
 * 익명화하는 사고를 막는다. 계정 조회가 실패해도 아무것도 바꾸지 않는다(조회 실패 ≠ 계정 없음).
 */
import { FieldPath, FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { log } from "../utils/helpers";

/** 익명화된 문서의 이메일 접두사 — 이미 처리한 문서를 건너뛰는 표식이기도 하다 */
export const DELETED_USER_EMAIL_PREFIX = "deleted-user-";
/** 한 번 실행에서 익명화할 수 있는 최대 건수 — 넘으면 이상 상황으로 보고 중단한다 */
export const MAX_ANONYMIZE_PER_RUN = 50;
/** admin getUsers 한 번에 조회할 수 있는 최대 식별자 수 */
const AUTH_LOOKUP_CHUNK = 100;
const PAGE = 500;

/**
 * 계정이 지워진 사용자 문서에 쓰는 내용. 예전 onUserDelete 와 같다.
 * role·organizationId 를 비워 기관 멤버 쿼리와 admin 존재 판정에서 빠지게 한다
 * (role-based-access §2.1 — 유일한 admin 탈퇴 시 superAdmin 이 복구).
 */
export function deletedUserPatch(uid: string): Record<string, unknown> {
    return {
        name: "*** (탈퇴된 사용자)",
        email: `${DELETED_USER_EMAIL_PREFIX}${uid}@example.com`,
        phone: "***-****-****",
        status: "disabled",
        role: null,
        organizationId: null,
        photoURL: "",
        // Timestamp — withdrawOrganization 등 다른 생명주기 필드와 타입을 맞춘다
        deletedAt: FieldValue.serverTimestamp(),
    };
}

export interface AnonymizeDeps {
    /** 아직 익명화되지 않은 users 문서의 uid 목록 */
    listActiveUserUids: () => Promise<string[]>;
    /** 주어진 uid 중 Auth 계정이 없는 것만 돌려준다 (최대 AUTH_LOOKUP_CHUNK 개씩 불린다) */
    findMissingAuthUids: (uids: string[]) => Promise<string[]>;
    anonymize: (uid: string) => Promise<void>;
}

export interface AnonymizeReport {
    checked: number;
    missing: number;
    anonymized: number;
    failed: number;
    aborted: boolean;
}

export async function runAnonymizeDeletedAuthUsers(deps: AnonymizeDeps): Promise<AnonymizeReport> {
    const uids = await deps.listActiveUserUids();
    const missing: string[] = [];
    for (let i = 0; i < uids.length; i += AUTH_LOOKUP_CHUNK) {
        missing.push(...(await deps.findMissingAuthUids(uids.slice(i, i + AUTH_LOOKUP_CHUNK))));
    }

    const report: AnonymizeReport = { checked: uids.length, missing: missing.length, anonymized: 0, failed: 0, aborted: false };
    if (missing.length === 0) return report;

    if (missing.length > MAX_ANONYMIZE_PER_RUN) {
        report.aborted = true;
        log("ERROR", "anonymizeDeletedAuthUsers", "계정 없는 사용자가 비정상적으로 많아 익명화를 중단했습니다 — 확인 필요", {
            checked: uids.length,
            missing: missing.length,
            limit: MAX_ANONYMIZE_PER_RUN,
            sample: missing.slice(0, 5),
        });
        return report;
    }

    for (const uid of missing) {
        try {
            await deps.anonymize(uid);
            report.anonymized++;
            log("INFO", "anonymizeDeletedAuthUsers", "유저 익명화 처리 완료", { uid });
        } catch (err: unknown) {
            report.failed++;
            log("ERROR", "anonymizeDeletedAuthUsers", "유저 익명화 실패 — 다음 실행에서 재시도", {
                uid,
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }
    return report;
}

export function defaultAnonymizeDeps(db: Firestore = getFirestore()): AnonymizeDeps {
    return {
        listActiveUserUids: async () => {
            const out: string[] = [];
            let last: string | null = null;
            for (;;) {
                let q = db.collection("users").orderBy(FieldPath.documentId()).limit(PAGE);
                if (last) q = q.startAfter(last);
                const snap = await q.get();
                for (const doc of snap.docs) {
                    const email = doc.get("email");
                    if (typeof email === "string" && email.startsWith(DELETED_USER_EMAIL_PREFIX)) continue;
                    out.push(doc.id);
                }
                if (snap.size < PAGE) return out;
                last = snap.docs[snap.docs.length - 1].id;
            }
        },
        findMissingAuthUids: async (uids) => {
            const result = await getAuth().getUsers(uids.map((uid) => ({ uid })));
            return result.notFound.flatMap((id) => ("uid" in id && typeof id.uid === "string" ? [id.uid] : []));
        },
        anonymize: async (uid) => {
            await db.collection("users").doc(uid).update(deletedUserPatch(uid));
        },
    };
}

export const anonymizeDeletedAuthUsers = onSchedule(
    {
        schedule: "30 3 * * *", // 매일 03:30 KST
        timeZone: "Asia/Seoul",
        retryCount: 0,
    },
    async function () {
        try {
            const report = await runAnonymizeDeletedAuthUsers(defaultAnonymizeDeps());
            console.log("anonymizeDeletedAuthUsers 완료", report);
        } catch (err: unknown) {
            // 사용자 목록·계정 조회 실패 — 아무것도 바꾸지 않았다. 다음 날 다시 돈다.
            log("ERROR", "anonymizeDeletedAuthUsers", "실행 실패 — 다음 실행에서 재시도", {
                error: err instanceof Error ? err.message : String(err),
            });
        }
    }
);

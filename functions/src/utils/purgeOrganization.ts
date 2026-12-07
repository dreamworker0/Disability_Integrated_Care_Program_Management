/**
 * purgeOrganizationData — 기관 하나의 데이터를 영구 삭제한다.
 *
 * 호출처: scheduler/autoPurgeOrgs(soft-delete·탈퇴 30일 후 자동), api/purgeOrganization
 * (superAdmin 이 화면에서 즉시 영구 삭제). 두 경로가 같은 범위를 지우도록 여기 하나로 모았다.
 *
 * 2026-09-26 이전에는 기관 문서와 소속 users 문서만 지워, 영구 삭제 뒤에도 이용자 개인정보·
 * 활동기록·Storage 파일·로그인 계정이 남았다. 이제는 아래를 모두 지운다.
 *
 * 지우는 것
 *   - orgId 로 격리된 업무 컬렉션 전체(하위 컬렉션 포함 — beneficiaries/{id}/hourHistories 등)
 *   - organizationId 로 격리된 컬렉션(classMatchings·notifications·feedbacks)
 *   - 소속 사용자의 favorites, users 문서, Firebase Auth 계정
 *   - Storage: organizations/{orgId}/ 와 소속 사용자의 feedbacks/{uid}/ (의견 첨부 이미지)
 *   - system/dashboardStats_{orgId} (superAdmin 대시보드 캐시)
 *   - 마지막으로 organizations/{orgId} 문서와 그 하위 설정 컬렉션
 *
 * 남기는 것
 *   - orders·payments(결제 주문·승인 내역) — 세법·전자상거래법상 거래 증빙 보관 의무(통상 5년).
 *     이용자 개인정보는 없고 기관·금액·주문 정보만 있다. (사용자 결정, 2026-09-26)
 *   - 소속으로 잡혀 있는 superAdmin 계정 — 플랫폼 운영자 계정이므로 지우지 않고 기관 연결만 끊는다.
 *
 * 기관 문서는 **맨 마지막에** 지운다. 중간 단계가 실패해도 기관 문서가 남아 있으면 다음 실행이
 * 같은 기관을 다시 찾아 이어서 지울 수 있다(모든 단계가 멱등). 기관 문서를 먼저 지우면 실패 시
 * 나머지 데이터가 영영 고아로 남는다.
 */
import type { Firestore, Query, BulkWriter } from "firebase-admin/firestore";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { getAuth } from "firebase-admin/auth";

/** orgId 필드로 기관을 격리하는 최상위 컬렉션 */
export const ORG_ID_COLLECTIONS = [
    "beneficiaries",
    "beneficiaryMonthlyActivities",
    "groups",
    "programs",
    "activityPlans",
    "activityRecords",
    "voucherPayments",
    "substituteStaff",
] as const;

/** organizationId 필드로 기관을 격리하는 최상위 컬렉션 (users 는 별도 처리) */
export const ORGANIZATION_ID_COLLECTIONS = ["classMatchings", "notifications", "feedbacks"] as const;

/** 영구 삭제에서 일부러 남기는 컬렉션 — 테스트가 이 목록을 고정한다 */
export const RETAINED_COLLECTIONS = ["orders", "payments"] as const;

export interface PurgeStorage {
    deleteFiles(options: { prefix: string }): Promise<unknown>;
}

export interface PurgeDeps {
    db: Firestore;
    storage: PurgeStorage;
    /** Firebase Auth 계정 삭제 (admin auth.deleteUsers) */
    deleteAuthUsers: (uids: string[]) => Promise<void>;
}

export interface PurgeReport {
    orgId: string;
    deletedDocs: number;
    deletedAuthUsers: number;
    keptSuperAdmins: number;
}

/** 실제 운영 의존성. 이미 없는 계정(user-not-found)은 성공으로 본다 — 재실행해도 안전하게. */
export function defaultPurgeDeps(): PurgeDeps {
    return {
        db: getFirestore(),
        storage: getStorage().bucket(),
        deleteAuthUsers: async (uids) => {
            const result = await getAuth().deleteUsers(uids);
            const realErrors = result.errors.filter((e) => e.error.code !== "auth/user-not-found");
            if (realErrors.length > 0) {
                throw new Error(`Auth 계정 삭제 실패 ${realErrors.length}건: ${realErrors[0].error.message}`);
            }
        },
    };
}

const PAGE = 300;

/** 쿼리에 걸리는 문서를 하위 컬렉션까지 모두 지운다. 지운 최상위 문서 수를 돌려준다. */
async function deleteQuery(db: Firestore, query: Query, writer: BulkWriter): Promise<number> {
    let deleted = 0;
    for (;;) {
        const snap = await query.limit(PAGE).get();
        if (snap.empty) return deleted;
        for (const doc of snap.docs) {
            await db.recursiveDelete(doc.ref, writer);
        }
        await writer.flush();
        deleted += snap.size;
        if (snap.size < PAGE) return deleted;
    }
}

export async function purgeOrganizationData(orgId: string, deps: PurgeDeps): Promise<PurgeReport> {
    const { db, storage, deleteAuthUsers } = deps;
    if (!orgId || orgId.includes("/")) throw new Error(`잘못된 기관 ID: ${orgId}`);

    const usersSnap = await db.collection("users").where("organizationId", "==", orgId).get();
    const superAdmins = usersSnap.docs.filter((d) => d.data().role === "superAdmin");
    const members = usersSnap.docs.filter((d) => d.data().role !== "superAdmin");
    const memberUids = members.map((d) => d.id);

    // 순서가 중요하다: 소속 사용자 목록(memberUids)이 필요한 단계(Storage 의견 첨부·즐겨찾기·로그인
    // 계정)를 users 문서를 지우기 **전에** 끝낸다. users 문서를 먼저 지우고 그 뒤에 실패하면, 재실행이
    // 소속 사용자를 더는 찾지 못해 로그인 계정·파일이 영영 남는다(에뮬레이터 테스트로 확인한 결함).

    // 1) Storage 파일 — 기관 폴더와 소속 사용자의 의견 첨부 이미지
    await storage.deleteFiles({ prefix: `organizations/${orgId}/` });
    for (const uid of memberUids) {
        await storage.deleteFiles({ prefix: `feedbacks/${uid}/` });
    }

    const writer = db.bulkWriter();
    let deletedDocs = 0;
    try {
        // 2) 소속 사용자의 즐겨찾기 (in 쿼리는 30개씩)
        for (let i = 0; i < memberUids.length; i += 30) {
            const chunk = memberUids.slice(i, i + 30);
            deletedDocs += await deleteQuery(db, db.collection("favorites").where("userId", "in", chunk), writer);
        }
        await writer.flush();

        // 3) 로그인 계정 — 이미 없는 계정은 성공으로 본다(재실행 안전). users 문서는 바로 다음 단계에서
        //    지우므로 익명화(scheduler/anonymizeDeletedAuthUsers)를 기다릴 필요가 없다.
        for (let i = 0; i < memberUids.length; i += 1000) {
            await deleteAuthUsers(memberUids.slice(i, i + 1000));
        }

        // 4) 사용자 문서 — superAdmin 은 기관 연결만 끊는다
        for (const doc of members) {
            await db.recursiveDelete(doc.ref, writer);
            deletedDocs++;
        }
        await writer.flush();
        for (const doc of superAdmins) {
            await doc.ref.update({ organizationId: FieldValue.delete() });
        }

        // 5) 업무 데이터 (하위 컬렉션 포함) — 기관 ID 로 찾으므로 재실행해도 빠짐없이 찾는다
        for (const col of ORG_ID_COLLECTIONS) {
            deletedDocs += await deleteQuery(db, db.collection(col).where("orgId", "==", orgId), writer);
        }
        for (const col of ORGANIZATION_ID_COLLECTIONS) {
            deletedDocs += await deleteQuery(db, db.collection(col).where("organizationId", "==", orgId), writer);
        }

        // 6) 대시보드 캐시
        await db.recursiveDelete(db.doc(`system/dashboardStats_${orgId}`), writer);
        await writer.flush();
    } finally {
        await writer.close();
    }

    // 7) 기관 문서와 하위 설정 컬렉션 — 반드시 마지막 (파일 상단 주석 참고)
    await db.recursiveDelete(db.doc(`organizations/${orgId}`));
    deletedDocs++;

    return {
        orgId,
        deletedDocs,
        deletedAuthUsers: memberUids.length,
        keptSuperAdmins: superAdmins.length,
    };
}

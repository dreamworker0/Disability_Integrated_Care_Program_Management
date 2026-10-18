/**
 * setCustomClaims — 사용자 문서 변경 시 Custom Claims 자동 설정
 *
 * users/{uid} 문서가 생성/수정/삭제될 때 Firebase Auth Custom Claims를 동기화.
 * Claims에 role과 orgId를 저장하여 Firestore 보안 규칙에서 get() 호출 없이
 * 역할/기관 검증이 가능하도록 함.
 */
import { onDocumentWritten } from "firebase-functions/firestore";
import { getAuth } from "firebase-admin/auth";
import { desiredClaims, sameClaims } from "../utils/customClaims";

export const setCustomClaims = onDocumentWritten(
    {
        document: "users/{uid}",
        region: "asia-northeast3",
    },
    async (event) => {
        const uid = event.params.uid;
        const after = event.data?.after?.data();

        try {
            if (!after) {
                // 문서 삭제 → Claims 초기화
                await getAuth().setCustomUserClaims(uid, {});
                console.log(`[CustomClaims] Claims 초기화: ${uid}`);
                return;
            }

            // 재직 상태(disabled/resigned)도 반영한다 — 회수 상태면 빈 claims (utils/customClaims).
            const newClaims = desiredClaims(after);

            // 변경 전 문서에서 도출한 목표값과 비교하여 불필요한 업데이트 방지
            // (role·orgId·회수 여부가 모두 같으면 스킵)
            const before = event.data?.before?.data();
            if (before && sameClaims(desiredClaims(before), newClaims)) {
                return;
            }

            await getAuth().setCustomUserClaims(uid, newClaims);
            if ("role" in newClaims) {
                console.log(
                    `[CustomClaims] Claims 설정 완료: ${uid} → role=${newClaims.role}, orgId=${newClaims.orgId}`
                );
            } else {
                console.log(`[CustomClaims] 재직 상태(${String(after.status)})로 Claims 회수: ${uid}`);
            }
        } catch (err: unknown) {
            // Auth에 존재하지 않는 UID인 경우 (문서만 있고 Auth 계정이 없는 경우)
            const authErr = err as { code?: string };
            if (authErr.code === "auth/user-not-found") {
                console.warn(
                    `[CustomClaims] Auth 계정 없음, Claims 설정 스킵: ${uid}`
                );
                return;
            }
            console.error(`[CustomClaims] Claims 설정 실패: ${uid}`, err);
        }
    }
);

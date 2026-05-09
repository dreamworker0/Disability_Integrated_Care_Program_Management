import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";

// 시스템 전역 옵션 - 유휴 리소스 절감 및 불필요한 과금 방지
setGlobalOptions({ 
    maxInstances: 50, 
    memory: "512MiB", 
    timeoutSeconds: 120, 
    region: "asia-northeast3",
    concurrency: 80
});

// Firebase Admin 초기화 (모든 다른 모듈보다 먼저 실행되어야 함)
initializeApp();

// Sentry 에러 모니터링 초기화 (initializeApp 이후에 로드)
import "./utils/sentry";

// =======================
// 1. API (Callable / HTTP)
// =======================
export { ocrDashboard } from "./api/ocrDashboard";
export { ocrDocument } from "./api/ocrDocument";
export { holidayProxy } from "./api/holidayProxy";
export { tmapProxy } from "./api/tmapProxy";
export { disableUser } from "./api/disableUser";
export { restoreUser } from "./api/restoreUser";
export { joinOrganization } from "./api/joinOrganization";
export { createReservationSafe } from "./api/createReservationSafe";
export { askAI } from "./api/askAI";
export { submitOrgApplication } from "./api/submitOrgApplication";
export { submitPublicFeedback } from "./api/submitPublicFeedback";
export { generateFeedbackDraft } from "./api/generateFeedbackDraft";
export { regenerateFeedbackDraft } from "./api/regenerateFeedbackDraft";
export { confirmPayment } from "./api/confirmPayment";
// webhook 이름이 모듈과 다를 수 있지만 우선 내보냄. 기존 index.ts에는 없었음 (주석 처리됨)

// =======================
// 2. Triggers (Firestore / Auth)
// =======================
export { onReservationCreated, onReservationUpdated, onReservationDeleted } from "./triggers/reservationTriggers";
export { setCustomClaims } from "./triggers/setCustomClaims";
export { trackFirstEmployee } from "./triggers/trackFirstEmployee";
export { onUserDelete } from "./triggers/onUserDelete";
export { notifyRoleChange } from "./triggers/notifyRoleChange";

// =======================
// 3. Scheduler
// =======================
export { syncHolidaysScheduled } from "./scheduler/syncHolidays";
export { backupFirestore } from "./scheduler/backupFirestore";
export { autoPurgeOrgs } from "./scheduler/autoPurgeOrgs";
export { archiveDriveLogs } from "./scheduler/archiveDriveLogs";
export { cleanupCertificateImages } from "./scheduler/cleanupCertificateImages";
export { sendInactiveOrgAlimtalkScheduled } from "./scheduler/sendInactiveOrgAlimtalkScheduled";
export { syncCalendarToApp } from "./scheduler/calendarSchedule";

// scheduler 폴더로 이동한 또 다른 파일들
// verifyMileageConsistency
// updateDriveLogStats

import { checkReservationReminders } from "./scheduler/reservationReminder";
export const reservationReminder = onSchedule(
    {
        schedule: "every 15 minutes",
        timeZone: "Asia/Seoul",
        retryCount: 0,
    },
    async function () {
        await checkReservationReminders();
    }
);

// =======================
// 4. Utils (알림 및 공통 헬퍼)
// =======================
export { sendAdminNotice } from "./utils/sendAdminNotice";
export { sendApprovalEmail } from "./utils/sendApprovalEmail";
export { sendManualApprovalAlimtalk } from "./utils/sendManualApprovalAlimtalk";
export { notifyNewApplication } from "./utils/notifyNewApplication";
export { sendFeedbackReply } from "./utils/sendFeedbackReply";
// 기존에 export하던 cleanupDuplicateLogs (scripts에 있음)
// export { cleanupDuplicateLogs } from "./scripts/cleanupDuplicateLogs";

// 미활성 기관 일괄 알림톡 발송
import { sendReminderAlimtalk } from "./utils/sendAlimtalk";

export const sendBulkReminder = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120, enforceAppCheck: true },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "인증이 필요합니다.");
        if (request.auth.token.role !== "superAdmin") throw new HttpsError("permission-denied", "시스템 관리자만 사용할 수 있습니다.");
        
        const db = getFirestore();
        const orgsSnap = await db.collection("organizations").where("status", "==", "approved").get();
        const results: { orgName: string; phone: string; success: boolean; message?: string }[] = [];
        let sentCount = 0; let failCount = 0; let noPhoneCount = 0;

        for (const orgDoc of orgsSnap.docs) {
            const org = orgDoc.data();
            const membersSnap = await db.collection("users").where("organizationId", "==", orgDoc.id).limit(1).get();
            if (!membersSnap.empty) continue;

            const phone = org.applicantPhone || org.phone;
            if (!phone) { noPhoneCount++; results.push({ orgName: org.name, phone: "-", success: false, message: "전화번호 없음" }); continue; }

            const name = org.applicantName || org.name;
            const inviteCode = org.inviteCode || "";
            if (!inviteCode) { results.push({ orgName: org.name, phone, success: false, message: "초대코드 없음" }); failCount++; continue; }

            const result = await sendReminderAlimtalk(phone, name, org.name, inviteCode);
            if (result.success) sentCount++; else failCount++;
            results.push({ orgName: org.name, phone, success: result.success, message: result.message });
        }
        console.log(`[BulkReminder] 완료: 성공 ${sentCount}, 실패 ${failCount}, 번호없음 ${noPhoneCount}`);
        return { sentCount, failCount, noPhoneCount, results };
    }
);

// =======================
// 5. Caching
// =======================
export { updateAggregatedStats } from "./caching/updateAggregatedStats";
export { recalculateAggregatedStats } from "./caching/recalculateAggregatedStats";
import { computeAllDashboardStats } from "./caching/computeDashboardStats";
export const computeDashboardStats = onSchedule(
    {
        schedule: "every 1 hours",
        timeZone: "Asia/Seoul",
        retryCount: 1,
        memory: "512MiB",
        timeoutSeconds: 300,
    },
    async function () {
        await computeAllDashboardStats();
    }
);
export { refreshDashboardStats } from "./caching/refreshDashboardStats";

// =======================
// 6. Scripts (일회성 & 수동 마이그레이션)
// =======================
export { backfillOrgCoords } from "./scripts/backfillOrgCoords";
export { cleanupDuplicateLogs } from "./scripts/cleanupDuplicateLogs";
export { warmupOcrFunction as warmupOcr } from "./scripts/warmupOcr";

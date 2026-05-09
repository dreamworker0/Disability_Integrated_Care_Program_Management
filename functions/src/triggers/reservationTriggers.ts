/**
 * reservationTriggers — 예약 Firestore 트리거 (Google Calendar 연동 + 푸시 알림)
 */
import { getFirestore } from "firebase-admin/firestore";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { sendPushToOrg, sendPushToUser, createInAppNotification } from "../utils/sendNotification";

/**
 * 예약 생성 시 -> 캘린더 이벤트 생성
 */
export const onReservationCreated = onDocumentCreated("reservations/{reservationId}", async (event) => {
    const reservation = event.data!.data();
    const reservationId = event.params.reservationId;



    // 푸시 알림 전송 (예약 관리자/지정 수신자에게)
    try {
        if (reservation.organizationId) {
            const title = reservation.status === 'pending' ? '새 예약 신청 (승인 대기)' : '새 차량 예약';
            const body = reservation.status === 'pending' 
                ? `${reservation.reservedByName || '사용자'}님이 ${reservation.vehicleName || '차량'} 예약을 신청했습니다. 승인 대기 중입니다.` 
                : `${reservation.reservedByName || '사용자'}님이 ${reservation.vehicleName || '차량'} 예약 (${reservation.date} ${reservation.startTime || ''})`;
            
            await sendPushToOrg(
                reservation.organizationId,
                { title, body },
                reservation.reservedByUid || reservation.reservedBy
            );
        }
    } catch (err: unknown) {
        console.error("Reservation " + reservationId + ": push notification failed", (err as Error).message);
    }
});

/**
 * 예약 수정 시 -> 캘린더 이벤트 수정 또는 삭제 + 알림 전송
 */
export const onReservationUpdated = onDocumentUpdated("reservations/{reservationId}", async (event) => {
    const before = event.data!.before.data();
    const after = event.data!.after.data();
    const reservationId = event.params.reservationId;



    // reminderSent / driveLogReminderSent 업데이트만 변경된 경우 무시
    if (before.status === after.status && before.date === after.date && before.startTime === after.startTime) {
        const ignoredFields = ["reminderSent", "driveLogReminderSent", "actualStartTime"];
        const nonIgnoredChanged = Object.keys(after).some(function (k) {
            return !ignoredFields.includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]);
        });
        if (!nonIgnoredChanged) return;
    }

    try {
        // 반려된 경우 (pending -> rejected)
        if (after.status === "rejected" && before.status === "pending") {
            if (after.reservedByUid || after.userId) {
                const uid = after.reservedByUid || after.userId;
                const bodyMsg = `${after.vehicleDisplayName || "차량"} 예약이 반려되었습니다.${after.rejectedReason ? ` 사유: ${after.rejectedReason}` : ''}`;
                await createInAppNotification(uid, "reservation_rejected", "❌ 예약 반려", bodyMsg, after.organizationId);
                await sendPushToUser(uid, { title: "❌ 예약 반려", body: bodyMsg });
            }
            return;
        }

        // 승인된 경우 (pending -> reserved)
        if (after.status === "reserved" && before.status === "pending") {
            if (after.reservedByUid || after.userId) {
                const uid = after.reservedByUid || after.userId;
                const bodyMsg = `${after.vehicleDisplayName || "차량"} 예약이 승인되었습니다. (${after.date} ${after.startTime || ""})`;
                await createInAppNotification(uid, "reservation_approved", "✅ 예약 승인", bodyMsg, after.organizationId);
                await sendPushToUser(uid, { title: "✅ 예약 승인", body: bodyMsg });
            }
            return;
        }

        // 취소된 경우 -> 알림 전송
        if (after.status === "cancelled" && before.status !== "cancelled") {
            // 예약자에게 취소 알림 (취소한 본인이 아닌 경우)
            if (after.userId) {
                await createInAppNotification(
                    after.userId,
                    "reservation_cancelled",
                    "🚫 예약 취소",
                    (after.vehicleDisplayName || "차량") + " 예약(" + after.date + " " + (after.startTime || "") + ")이 취소되었습니다.",
                    after.organizationId
                );
                await sendPushToUser(after.userId, {
                    title: "🚫 예약 취소",
                    body: (after.vehicleDisplayName || "차량") + " 예약(" + after.date + ")이 취소되었습니다.",
                });
            }
            return;
        }

        // 일반 수정 -> 변경 알림
        const relevantFields = ["date", "startTime", "endTime", "vehicleName", "purpose", "destination", "reservedByName"];
        const changed = relevantFields.some(function (f) { return before[f] !== after[f]; });

        if (changed) {
            // 예약자에게 변경 알림
            if (after.userId) {
                const changeParts: string[] = [];
                if (before.date !== after.date) changeParts.push("날짜: " + after.date);
                if (before.startTime !== after.startTime || before.endTime !== after.endTime) {
                    changeParts.push("시간: " + (after.startTime || "") + "~" + (after.endTime || ""));
                }
                if (before.destination !== after.destination) changeParts.push("목적지: " + (after.destination || ""));

                const changeMsg = changeParts.length > 0
                    ? (after.vehicleDisplayName || "차량") + " 예약이 변경되었습니다. (" + changeParts.join(", ") + ")"
                    : (after.vehicleDisplayName || "차량") + " 예약 정보가 변경되었습니다.";

                await createInAppNotification(
                    after.userId,
                    "reservation_changed",
                    "✏️ 예약 변경",
                    changeMsg,
                    after.organizationId
                );
                await sendPushToUser(after.userId, {
                    title: "✏️ 예약 변경",
                    body: changeMsg,
                });
            }
        }
    } catch (err: unknown) {
        console.error("Reservation " + reservationId + ": notification update failed", (err as Error).message);
    }
});


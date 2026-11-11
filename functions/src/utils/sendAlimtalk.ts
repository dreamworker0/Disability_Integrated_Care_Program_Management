/**
 * sendAlimtalk — Cafe24 PHP 프록시를 통한 카카오 알림톡 발송 헬퍼
 *
 * Cloud Functions에서 메시지를 구성하고, PHP 프록시는 알리고 API로 패스스루합니다.
 * Node.js의 \n은 확실히 LF(0x0A)이므로 CRLF 문제가 발생하지 않습니다.
 */

import { fetchWithRetry } from "./fetchWithRetry";
import { getServiceUrl } from "./serviceUrls";

interface AlimtalkResult {
    success: boolean;
    code?: number;
    message?: string;
}

const SERVICE_URL = getServiceUrl();

// 전화번호는 개인정보 — Cloud Logging 에 평문으로 남기지 않는다 (프로젝트 Viewer 도 로그 열람 가능)
function maskPhone(phone: string): string {
    const clean = phone.replace(/-/g, "");
    return clean.length >= 7 ? `${clean.slice(0, 3)}****${clean.slice(-2)}` : "***";
}

/**
 * 승인 알림톡 발송 (Cafe24 프록시 경유)
 */
export async function sendApprovalAlimtalk(
    phone: string,
    name: string,
    centerName: string,
    inviteCode: string
): Promise<AlimtalkResult> {
    const proxyUrl = process.env.ALIMTALK_PROXY_URL;
    const proxyToken = process.env.ALIMTALK_PROXY_TOKEN?.trim(); // 시크릿 등록 시 섞인 개행·공백이 헤더를 깨지 않게

    if (!proxyUrl || !proxyToken) {
        console.error("[Alimtalk] ❌ 프록시 환경변수가 설정되지 않았습니다.");
        return { success: false, message: "프록시 환경변수 미설정" };
    }

    // 전화번호 하이픈 제거
    const cleanPhone = phone.replace(/-/g, "");

    // 서비스 링크 (초대코드 포함)
    const serviceLink = `${SERVICE_URL}?code=${inviteCode}`;

    // 메시지 본문 구성 (Node.js \n = 확실한 LF)
    const message = [
        `안녕하세요. ${name}님!`,
        `${centerName}에서 신청해주셔서 감사합니다.`,
        "",
        "아래 정보를 사용하여 기관관리자로 등록해주세요.",
        `서비스 링크 : ${serviceLink}`,
        "로그인 방법 : 구글 계정으로 로그인",
        `초대 코드 : ${inviteCode}`,
        "",
        "안내사항",
        "- 이 초대 코드로 처음 등록하는 Google 계정이 기관관리자로 등록됩니다.",
        "- 초대 코드는 안전하게 보관해주세요.",
    ].join("\n");

    // 알리고 API 파라미터 (PHP에서 인증 정보 추가)
    // UJ_8527("장애인통합돌봄기록관리 링크와 초대코드", 2026-07-29 승인) 템플릿은 버튼 없음 — button_1 미포함
    // 위 message 는 알리고 등록 본문과 문자 단위로 일치해야 한다. 문구를 고치려면 템플릿을 새로 등록할 것
    const aligoParams: Record<string, string> = {
        tpl_code: "UJ_8527",
        receiver_1: cleanPhone,
        recvname_1: name,
        subject_1: "장애인통합돌봄기록관리",
        emtitle_1: "기관 신청이 승인됐습니다.",
        message_1: message,
    };

    try {
        const response = await fetchWithRetry(proxyUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-Token": proxyToken,
            },
            body: JSON.stringify({ aligo_params: aligoParams }),
            timeoutMs: 8000, // 넉넉하게 8초 타임아웃
            // 발송 POST는 비멱등 — 프록시가 이미 Aligo로 전달한 뒤 응답만 늦어도
            // 재시도하면 사용자에게 같은 알림톡이 중복 발송된다. 재시도 금지
            // (sendInactiveOrgAlimtalkScheduled 의 retryCount: 0 과 같은 원칙).
            retries: 0,
        });

        const rawResult = await response.json() as Record<string, unknown>;
        const result: AlimtalkResult = {
            success: Boolean(rawResult.success),
            code: typeof rawResult.code === 'number' ? rawResult.code : undefined,
            message: typeof rawResult.message === 'string' ? rawResult.message : undefined,
        };
        console.log(`[Alimtalk] 프록시 응답: ${JSON.stringify(result)}`);

        if (result.success) {
            console.log(`[Alimtalk] ✅ 알림톡 발송 성공: ${maskPhone(phone)}`);
        } else {
            console.error(`[Alimtalk] ❌ 알림톡 발송 실패: code=${result.code}, message=${result.message}`);
        }

        return result;
    } catch (err: unknown) {
        console.error("[Alimtalk] ❌ 프록시 호출 중 예외:", (err as Error).message);
        return { success: false, message: (err as Error).message };
    }
}

/**
 * 기관 신청 반려 알림톡 발송 (템플릿 UJ_8528, 2026-07-29 승인)
 *
 * 아래 message 는 알리고 등록 본문과 문자 단위로 일치해야 한다. 등록 본문의 변수는
 * 한글명(`#{이름}` `#{기관명}` `#{신청일자}` `#{반려사유}`)이라 승인 템플릿(UJ_8527)과
 * 규약이 다르지만, API 로는 치환이 끝난 message_1 을 보내므로 변수명 자체는 영향이 없다.
 * 강조표기(subject_1)는 "장애인 통합돌봄기록관리" — 승인 템플릿과 달리 **띄어쓰기가 있다.**
 *
 * @param appliedAt 신청일자 표시 문자열 (예: "2026년 7월 29일")
 * @param reason 반려 사유. 여러 줄 가능. 호출측에서 사유 라벨+상세를 조합해 넘긴다.
 */
export async function sendRejectionAlimtalk(
    phone: string,
    name: string,
    centerName: string,
    appliedAt: string,
    reason: string
): Promise<AlimtalkResult> {
    const proxyUrl = process.env.ALIMTALK_PROXY_URL;
    const proxyToken = process.env.ALIMTALK_PROXY_TOKEN?.trim(); // 시크릿 등록 시 섞인 개행·공백이 헤더를 깨지 않게

    if (!proxyUrl || !proxyToken) {
        console.error("[Alimtalk] ❌ 프록시 환경변수가 설정되지 않았습니다.");
        return { success: false, message: "프록시 환경변수 미설정" };
    }

    const cleanPhone = phone.replace(/-/g, "");

    // 알림톡 본문 상한은 1,000자다. 고정 문구가 약 150자이므로 사유를 700자로 잘라
    // 상세 사유가 길어도 발송 자체가 거부되지 않게 한다.
    const safeReason = reason.length > 700 ? `${reason.slice(0, 699)}…` : reason;

    const message = [
        `안녕하세요, ${name}님.`,
        "장애인 통합돌봄기록관리 프로그램에 신청하신 기관 등록이 아래와 같은 사유로 반려되었습니다.",
        "내용을 확인하신 후 정보를 수정하여 다시 신청해 주시기 바랍니다.",
        `■ 신청 기관: ${centerName}`,
        `■ 신청 일자: ${appliedAt}`,
        "■ 반려 사유:",
        safeReason,
    ].join("\n");

    // UJ_8528 템플릿은 버튼 없음 — button_1 미포함
    const aligoParams: Record<string, string> = {
        tpl_code: "UJ_8528",
        receiver_1: cleanPhone,
        recvname_1: name,
        subject_1: "장애인 통합돌봄기록관리",
        emtitle_1: "기관 신청 결과 안내",
        message_1: message,
    };

    try {
        const response = await fetchWithRetry(proxyUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-Token": proxyToken,
            },
            body: JSON.stringify({ aligo_params: aligoParams }),
            timeoutMs: 8000,
            // 발송 POST는 비멱등 — 재시도 시 알림톡 중복 발송 위험 (위 sendApprovalAlimtalk 참고)
            retries: 0,
        });

        const rawResult = await response.json() as Record<string, unknown>;
        const result: AlimtalkResult = {
            success: Boolean(rawResult.success),
            code: typeof rawResult.code === 'number' ? rawResult.code : undefined,
            message: typeof rawResult.message === 'string' ? rawResult.message : undefined,
        };
        console.log(`[Alimtalk] 반려 프록시 응답: ${JSON.stringify(result)}`);

        if (result.success) {
            console.log(`[Alimtalk] ✅ 반려 안내 발송 성공: ${maskPhone(phone)}`);
        } else {
            console.error(`[Alimtalk] ❌ 반려 안내 발송 실패: code=${result.code}, message=${result.message}`);
        }

        return result;
    } catch (err: unknown) {
        console.error("[Alimtalk] ❌ 반려 프록시 호출 중 예외:", (err as Error).message);
        return { success: false, message: (err as Error).message };
    }
}

/**
 * 미활성 기관 리마인드 알림톡 발송
 *
 * ⚠️ tpl_code 가 선행 서비스(주간활동)의 UH_3883 그대로다. 통합돌봄용 리마인드 템플릿은
 * **등록하지 않기로 결정했다(2026-07-29)** — 승인(UJ_8527)·반려(UJ_8528)만 등록했다.
 * 아래 message 본문에는 서비스명이 없어 통과할 수도 있으나 subject_1/emtitle_1 이 UH_3883
 * 등록값과 일치하는지 검증되지 않았다. 호출부(sendInactiveOrgAlimtalkScheduled,
 * sendBulkReminder)를 실제로 쓰기 전에 1건 테스트 발송으로 확인할 것
 * (docs/통합돌봄-분기-체크리스트.md 2-3).
 */
export async function sendReminderAlimtalk(
    phone: string,
    name: string,
    centerName: string,
    inviteCode: string
): Promise<AlimtalkResult> {
    const proxyUrl = process.env.ALIMTALK_PROXY_URL;
    const proxyToken = process.env.ALIMTALK_PROXY_TOKEN?.trim(); // 시크릿 등록 시 섞인 개행·공백이 헤더를 깨지 않게

    if (!proxyUrl || !proxyToken) {
        console.error("[Alimtalk] ❌ 프록시 환경변수가 설정되지 않았습니다.");
        return { success: false, message: "프록시 환경변수 미설정" };
    }

    const cleanPhone = phone.replace(/-/g, "");
    const serviceLink = `${SERVICE_URL}?code=${inviteCode}`;

    const message = [
        `안녕하세요. ${name}님!`,
        `${centerName}의 관리자로 등록해주세요.`,
        "",
        "승인된 기관이지만 아직 관리자 등록이 완료되지 않았습니다.",
        "아래 정보를 사용하여 등록을 완료해주세요.",
        "",
        `서비스 링크 : ${serviceLink}`,
        "로그인 방법 : 구글 계정으로 로그인",
        `초대 코드 : ${inviteCode}`,
        "",
        "문의사항이 있으시면 언제든 연락주세요.",
    ].join("\n");

    // 알리고 API 파라미터 (PHP에서 인증 정보 추가)
    // UH_3883 템플릿은 버튼 없음 — button_1 미포함
    const aligoParams: Record<string, string> = {
        tpl_code: "UH_3883",
        receiver_1: cleanPhone,
        recvname_1: name,
        subject_1: "장애인통합돌봄기록관리",
        emtitle_1: "기관 관리자 등록해주세요.",
        message_1: message,
    };

    try {
        const response = await fetchWithRetry(proxyUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-API-Token": proxyToken,
            },
            body: JSON.stringify({ aligo_params: aligoParams }),
            timeoutMs: 8000,
            // 발송 POST는 비멱등 — 재시도 시 알림톡 중복 발송 위험 (위 sendApprovalAlimtalk 참고)
            retries: 0,
        });

        const rawResult = await response.json() as Record<string, unknown>;
        const result: AlimtalkResult = {
            success: Boolean(rawResult.success),
            code: typeof rawResult.code === 'number' ? rawResult.code : undefined,
            message: typeof rawResult.message === 'string' ? rawResult.message : undefined,
        };
        console.log(`[Alimtalk] 리마인드 프록시 응답: ${JSON.stringify(result)}`);

        if (result.success) {
            console.log(`[Alimtalk] ✅ 리마인드 발송 성공: ${maskPhone(phone)}`);
        } else {
            console.error(`[Alimtalk] ❌ 리마인드 발송 실패: code=${result.code}, message=${result.message}`);
        }

        return result;
    } catch (err: unknown) {
        console.error("[Alimtalk] ❌ 리마인드 프록시 호출 중 예외:", (err as Error).message);
        return { success: false, message: (err as Error).message };
    }
}

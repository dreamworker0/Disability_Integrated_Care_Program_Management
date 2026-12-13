/**
 * piiMask — Discord 알림·오류 경보에 개인정보를 평문으로 싣지 않기 위한 가림 함수.
 *
 * Discord 웹훅 채널은 선행 서비스(주간활동·방과후활동)와 함께 쓰는 외부 채팅방이다(utils/discord.ts).
 * 신청자 휴대폰·이메일, 건의 원문(직원이 이용자 이름·장애 정보를 적을 수 있다)이 그대로 올라갔다
 * (2026-12-13 보안 점검). 알림은 "무슨 일이 생겼는지"만 알리고, 누구인지·무슨 내용인지는
 * 운영자가 관리 화면에서 확인한다.
 */

/** 휴대폰 번호 → "010****78". 숫자가 7자리 미만이면 "***". */
export function maskPhone(phone: unknown): string {
    if (typeof phone !== "string") return "***";
    const clean = phone.replace(/\D/g, "");
    return clean.length >= 7 ? `${clean.slice(0, 3)}****${clean.slice(-2)}` : "***";
}

/** 이메일 → "ab***@example.com". 도메인은 남긴다(어느 기관·서비스 주소인지는 대응에 필요). */
export function maskEmail(email: unknown): string {
    if (typeof email !== "string" || !email.includes("@")) return "***";
    const at = email.lastIndexOf("@");
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}

/** 사람 이름 → "홍**". 첫 글자만 남긴다. */
export function maskName(name: unknown): string {
    if (typeof name !== "string" || !name.trim()) return "***";
    const chars = Array.from(name.trim());
    return `${chars[0]}${"*".repeat(Math.max(1, Math.min(chars.length - 1, 4)))}`;
}

const EMAIL_KEY_RE = /e-?mail/i;
const PHONE_KEY_RE = /phone|tel|mobile/i;

/**
 * 오류 경보 문맥(captureError 의 context)에서 이메일·전화번호로 보이는 키의 값을 가린다.
 * 한 단계 아래 객체까지 본다. 원본은 바꾸지 않는다.
 */
export function redactPiiContext(context: Record<string, unknown>, depth = 0): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(context)) {
        if (EMAIL_KEY_RE.test(key)) out[key] = maskEmail(value);
        else if (PHONE_KEY_RE.test(key)) out[key] = maskPhone(value);
        else if (depth < 1 && value && typeof value === "object" && !Array.isArray(value)) {
            out[key] = redactPiiContext(value as Record<string, unknown>, depth + 1);
        } else out[key] = value;
    }
    return out;
}

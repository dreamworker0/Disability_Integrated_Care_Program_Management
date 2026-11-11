import * as logger from "firebase-functions/logger";

const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || "";

/**
 * 웹훅 메시지에 표시되는 발신자 이름.
 *
 * 이 웹훅은 선행 서비스(주간활동·방과후활동)와 **채널을 공용으로 쓴다**(2026-07-29 결정).
 * 알림 제목에는 서비스명이 없어서("🏢 🆕 새 기관 신청 접수", "🚨 Cloud Function Error: …")
 * 이 값이 없으면 세 서비스의 알림을 구분할 수 없다. 함수 이름은 세 리포에서 동일하다.
 * 채널을 분리하게 되면 그때 지워도 된다.
 */
const DISCORD_USERNAME = "장애인 통합돌봄";

export interface DiscordAlertOptions {
    title: string;
    description: string;
    color?: number; // 디스코드 색상 코드 (기본: 빨간색)
    fields?: { name: string; value: string; inline?: boolean }[];
}

/**
 * Discord Webhook으로 알림 메시지(Embed 형태)를 전송합니다.
 * 환경 변수 DISCORD_WEBHOOK_URL이 설정되어 있어야 동작합니다.
 * @param options 알림 제목, 내용, 색상 및 필드
 */
export async function sendDiscordAlert({
    title,
    description,
    color = 16711680, // Error Red (16진수 FF0000)
    fields = [],
}: DiscordAlertOptions): Promise<void> {
    if (!DISCORD_WEBHOOK_URL) {
        // 웹훅 URL이 설정되지 않은 로컬/테스트 환경에서는 조용히 넘어갑니다.
        return;
    }

    try {
        const response = await fetch(DISCORD_WEBHOOK_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            // 발송은 핸들러 종료 전에 기다려지므로(sentry.flushSentry) 웹훅이 멈춰도 함수가 묶이지 않게 끊는다.
            signal: AbortSignal.timeout(5000),
            body: JSON.stringify({
                username: DISCORD_USERNAME,
                embeds: [
                    {
                        title,
                        description: description.substring(0, 4000), // Discord 본문 길이 제한 방어
                        color,
                        timestamp: new Date().toISOString(),
                        fields,
                    },
                ],
            }),
        });

        if (!response.ok) {
            logger.warn(`[Discord Webhook] Failed with status: ${response.status}`);
        }
    } catch (e) {
        logger.error("[Discord Webhook] Request error", e);
    }
}

/**
 * Secret Manager 파라미터 단일 정의.
 *
 * defineSecret 값은 함수 옵션 `secrets: [...]` 에 선언한 함수에만 동명의
 * 환경변수로 마운트된다. 발송 헬퍼(sendAlimtalk·sendApprovalEmail 등)는
 * process.env 로 읽으므로, **헬퍼를 (간접) 호출하는 모든 함수가 여기 시크릿을
 * 선언해야 한다** — 누락하면 런타임에 "환경변수 미설정"으로 발송이 조용히 실패한다.
 *
 * 배포 전 필수 (미등록 시 deploy --only functions 가 실패):
 *   firebase functions:secrets:set GMAIL_APP_PASSWORD
 *   firebase functions:secrets:set ALIMTALK_PROXY_TOKEN
 *   firebase functions:secrets:set ANTHROPIC_API_KEY
 *   firebase functions:secrets:set GEMINI_API_KEY
 * 등록 후 functions/.env 의 같은 키는 제거할 것 — 남아 있으면 Secret Manager
 * 바인딩과 충돌해 해당 함수 배포가 400으로 실패한다(2026-06-10 TOSS/GEMINI 전환 때 확인).
 *
 * 비밀이 아닌 설정(GMAIL_USER·ALIMTALK_PROXY_URL·NEW_ORG_ALERT_EMAIL)은 .env 유지.
 */
import { defineSecret } from "firebase-functions/params";

export const GMAIL_APP_PASSWORD = defineSecret("GMAIL_APP_PASSWORD");
export const ALIMTALK_PROXY_TOKEN = defineSecret("ALIMTALK_PROXY_TOKEN");
// AI 키 두 개 — 앱의 AI 기능(AI에게 묻기·피드백 답변 초안·기관 서류 OCR)은 Claude 를 먼저 부르고
// 실패하면 Gemini 로 대신 처리한다(utils/aiText.ts). 그래서 AI 를 부르는 함수는 **둘 다** 선언한다.
// 둘 중 하나라도 Secret Manager 에 없으면 그 함수들의 배포가 실패한다.
export const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
export const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

/** AI 를 부르는 함수의 `secrets` 옵션에 펼쳐 넣는다. */
export const AI_SECRETS = [ANTHROPIC_API_KEY, GEMINI_API_KEY];

/** 런타임에 두 키 값을 꺼낸다 — 핸들러 안에서만 부를 것(배포 시점에는 값이 없다). */
export function aiKeys(): { anthropic: string; gemini: string } {
    return { anthropic: ANTHROPIC_API_KEY.value(), gemini: GEMINI_API_KEY.value() };
}

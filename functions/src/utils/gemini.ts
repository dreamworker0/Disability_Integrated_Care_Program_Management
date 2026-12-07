import { GoogleGenAI } from "@google/genai";

/**
 * Gemini Developer API 버전.
 *
 * `@google/genai` 3.0 부터 SDK 기본값이 `v1beta` → `v1` 로 바뀌었다. `v1` 에는 일부 모델·별칭과
 * 기능이 없어서, 기본값을 따라가면 SDK 업그레이드만으로 운영 호출이 조용히 달라질 수 있다.
 * 단위 테스트는 SDK 를 모킹하므로 그 차이를 잡지 못한다. 2.x 시절과 같은 `v1beta` 를 명시해 둔다.
 * `v1` 로 옮길 때는 쓰는 모델(`gemini-3.1-flash-lite`)과 `responseMimeType` 이 `v1` 에서 되는지
 * 실제 호출로 확인한 뒤 바꾼다.
 */
export const GEMINI_API_VERSION = "v1beta";

/** 시크릿 값 끝의 개행·공백(Secret Manager 등록 시 흔함)은 인증 실패로 이어지므로 다듬어서 넘긴다. */
export function createGeminiClient(apiKey: string): GoogleGenAI {
    return new GoogleGenAI({ apiKey: apiKey.trim(), apiVersion: GEMINI_API_VERSION });
}

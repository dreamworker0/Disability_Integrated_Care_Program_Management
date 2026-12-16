# ADR-0011: 앱의 AI 를 Claude 로 — Gemini 는 예비로 남긴다

- **상태**: Accepted (2026-12-16)
- **관련 코드**: `functions/src/utils/aiText.ts`(단일 창구), `functions/src/utils/secretParams.ts`(`AI_SECRETS`·`aiKeys()`)

---

## 맥락

앱 안에서 AI 를 쓰는 기능은 세 가지이고, 모두 Gemini `gemini-3.1-flash-lite` 하나로 돌았다.

| 기능 | 함수 | 성격 |
|---|---|---|
| AI에게 묻기 | `askAI` | 로그인 사용자가 답을 기다린다. 매번 FAQ 전체(약 1만 토큰)를 싣는다 |
| 피드백 답변 초안 | `generateFeedbackDraft`(트리거) · `regenerateFeedbackDraft` | 정해진 말투로 답변 초안. 첨부 이미지 포함. 건수 적음 |
| 기관 서류 OCR | `analyzeOrgDocument` ← `ocrDocument` · `submitOrgApplication` · `autoApproveOrgApplication` | 판독 결과가 **기관 자동 승인**을 가른다. 건수 아주 적음 |

운영자가 Claude API 키를 마련해 Claude 를 기본으로 쓰기로 했다.

## 결정

1. **기능별로 모델을 나눈다.** AI에게 묻기는 `claude-haiku-5-5`(`fast`), 피드백 초안과 서류 OCR 은
   `claude-sonnet-5-5`(`quality`). Opus 는 셋 다 과하다 — 복잡한 추론이 필요 없는 일에 비용이 Haiku 의 약 40배이고 느리다.
2. **Claude 가 실패하면 Gemini 가 같은 입력으로 대신 답한다.** 장애·한도·키 없음·거절(`refusal`)·빈 응답·
   Claude 가 받지 않는 첨부 형식(HEIC 등) 모두 해당한다. 두 번째 호출까지 실패해야 호출부의 기존 오류 처리로 간다.
   그래서 AI 를 부르는 함수는 `secrets: AI_SECRETS` 로 **두 키를 다** 선언한다.
3. **사고(thinking)는 끈다.** 셋 다 짧은 판독·작성이라 flash-lite 시절처럼 바로 답하게 한다.
   Haiku 5.5 는 `{type: "disabled"}`, Sonnet 5.5 는 disabled 가 400 이라 `{type: "between_tools"}`.
4. **Claude 요청에는 샘플링 값(`temperature`)을 싣지 않는다** — 두 모델 모두 기본값이 아닌 값을 400 으로 거절한다.
   `askAI` 의 `temperature: 0.3` 은 Gemini 예비 호출에만 남았다.
5. **서버측 거절 폴백(`fallbacks`) 파라미터는 쓰지 않는다.** Sonnet 5.5 의 폴백 모델은 `between_tools` 를 받지 않고,
   거절은 어차피 Gemini 예비 처리가 받는다.
6. **Claude 제한 시간은 호출부마다 함수 제한 시간 안에 Gemini 가 들어갈 여유를 남겨 정한다.**
   askAI 12s·재시도 0(함수 30s), 초안 트리거 30s·재시도 1(90s), 초안 재생성 25s·재시도 0(60s), OCR 30s·재시도 1(120s).

## 결과

- 개인정보처리방침 제3조에 처리 업체(Anthropic, 장애 시 Google)와, 질문·의견 본문도 AI 로 간다는 사실을 적었다.
- 새 시크릿 `ANTHROPIC_API_KEY` 가 **배포 전에** Secret Manager 에 있어야 한다. 없으면 위 6개 함수의 배포가 실패한다.
  `deploy.yml` 의 `functions/.env` 필터에도 넣었다(같은 키가 `.env` 에 있으면 배포가 400).
- 예비 처리가 조용히 일하므로, Claude 가 계속 실패해도 사용자 화면에는 티가 나지 않는다.
  로그의 `Claude 실패 → Gemini 로 대신 처리` 경고가 유일한 신호다(`OPERATIONS.md` 장애 표).
- 비용 감각(입력 기준): AI에게 묻기 1회 약 1~2원(Haiku). 초안·OCR 은 Sonnet 이지만 건수가 적다.

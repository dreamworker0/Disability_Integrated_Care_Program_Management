# 출처 및 라이선스

이 `design-plan-review` 스킬의 **방법론**(7개 리뷰 패스, 0~10 평가→10점정의→수정→재평가 루프,
AI 슬롭 블랙리스트, 리트머스 체크, 완료 요약 표, "주관 아닌 원칙 기반 취향")은 다음에서 이식·각색했다.

- **gstack** `/plan-design-review` — https://github.com/garrytan/gstack
- 라이선스: MIT (© Garry Tan)

이식 시 gstack 의 **designer 바이너리·Codex(OpenAI) 외부 비평·`~/.gstack/` 산출물·`$D variants`
목업 자동 생성·ExitPlanMode 게이트**는 제거했다. 대신 이 프로젝트의 실제 디자인 시스템
(`.agent/rules/design-system.md`, `src/index.css` 의 `@theme`·`btn-soft-*`/`badge-*` 공통 클래스),
모바일 우선 PWA, 접근성 비협상 원칙에 맞춰 재작성하고, **다크 모드 패스(Pass 7)**를 추가했다.
목업은 선택 기능으로, 필요 시 이 프로젝트 스택으로 직접 생성한다(외부 도구 미사용).

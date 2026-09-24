---
name: deploy-gh-actions
description: 표준 배포 경로 — master 머지가 ci.yml 통과 후 deploy.yml로 프로덕션에 자동 배포된다 (ADR-0006)
---

# 🚀 GitHub Actions 배포 — 표준 경로

**이 프로젝트의 표준 배포는 GitHub Actions다** (ADR-0006 완료, 2026-08-08).
예전 이 문서에 있던 "Actions는 사용하지 않는다, 배포는 로컬 CLI" 서술은 폐기됐다.

## 배포 흐름

```
PR 머지(master) → ci.yml   (린트·타입·테스트·커버리지·Rules·E2E·번들, 약 8분)
                → 성공 시 deploy.yml 자동 실행 (약 4분)
                → Hosting + Functions + Firestore Rules/Indexes 배포
                → Cloud Run invoker 바인딩 자동 검증 (verify:invoker-bindings)
```

**머지는 곧 릴리스다.** 머지 전에 [deploy-guard](../rules/deploy-guard.md)의 검증
(`PREPUSH_FULL=1 sh .husky/pre-push` + `npm run lint`)을 끝낸다.
배포 계정은 최소권한 `github-deploy@`이며 Firestore 데이터 접근 권한이 없다.

## 배포 상태 확인

- GitHub → Actions → `Deploy — 프로덕션 배포`, 또는 `gh run list` / `gh run view`.
- 🚨 **워크플로가 초록이라고 배포된 것이 아니다.** 잡이 skip돼도 실행은 success로 끝난다.
  `deploy` 잡의 **스텝 단위 결론**으로 확인한다 — `Deploy Hosting`과
  `Deploy Functions & Rules & Indexes`가 success여야 하고, 1분 미만 실행은 skip이다
  (2026-08-08 실제 사례). 상세: OPERATIONS.md §0.

## 좁은 수동 배포

Actions → `Deploy — 프로덕션 배포` → `Run workflow`:

| 입력 | 값 |
|---|---|
| `confirm` | `disability-integrated-care` (그대로 타이핑해야 통과) |
| `scope` | `all` · `hosting` · `functions-rules-indexes` 중 선택 |

수동 실행도 **대상 커밋의 CI 성공을 확인**하므로 검증 우회 수단이 아니다.

## 주의

- `preview.yml`은 **Actions UI에서 수동 비활성** 상태다 — 이 비활성은 레포 설정에만 있어
  워크플로 파일만 읽어서는 알 수 없고, `Enable workflow` 한 번이면 되살아난다. 켜면 PR마다
  프로덕션 프로젝트에 인증 없이 접근 가능한 공개 프리뷰 URL이 생긴다(2026-08-08 실증).
- 로컬 CLI 배포는 폴백으로 남는다 → [/deploy](deploy.md). **로컬 배포는 일시적이다** —
  master가 CI/CD의 정본이라 다음 master 배포가 덮어쓴다. 롤백도 같다: 로컬 롤백 후
  master를 revert해야 확정된다(ROLLBACK.md).
- `.github/dependabot.yml`은 2026-09-15 재도입했다(월 1회, 보안 PR 그룹핑 —
  [R10](../rules/do-not-reintroduce.md) 해제). Dependabot PR 도 master 머지는 곧 배포다.

---
name: deploy-gh-actions
description: (해당 없음) 이 프로젝트는 GitHub Actions로 배포하지 않는다 — /deploy 워크플로우를 쓸 것
---

# ⛔ GitHub Actions 배포 — 이 프로젝트에는 해당 없음

이 워크플로우는 포크 원본(주간활동 레포)의 흔적이다. **이 프로젝트에서는 사용하지 않는다.**

`origin`(`dreamworker0/Disability_Integrated_Care_Program_Management`, PRIVATE, `master`만)은 **백업용**이며
레포 단위로 **Actions가 비활성화**되어 있다:

```bash
gh api repos/dreamworker0/Disability_Integrated_Care_Program_Management/actions/permissions
# → {"enabled": false, ...}
```

따라서:

- master 푸시로 `deploy.yml`이 실행되는 일은 **없다**. `gh run list` / `gh run watch`를 기다리지 말 것 —
  실행 이력 자체가 생기지 않는다.
- `.github/workflows/*`(`ci.yml`·`deploy.yml`·`preview.yml`·`lighthouse.yml`·`pr-review-gemini.yml`)는
  전부 포크에서 물려받은 **dormant** 파일이다. 배포 경로로 취급하지 않는다.
- `.github/dependabot.yml`은 **제거했다.** Dependabot은 Actions 설정과 무관하게 동작해서, 레포 생성
  직후 검증 불가능한 의존성 PR 3건을 열었다 (재도입 금지 [R10](../rules/do-not-reintroduce.md)).
  의존성 업데이트는 로컬에서 전체 테스트를 돌려 진행한다.

## 배포하려면

→ [`/deploy`](deploy.md) 워크플로우 (로컬 Firebase CLI). 선행 규칙은 [deploy-guard](../rules/deploy-guard.md).

## Actions를 켜려고 한다면

**그냥 켜지 말 것.** 먼저 아래를 해결해야 한다.

1. 새 레포에는 시크릿(`ENV_FILE`·`FIREBASE_SERVICE_ACCOUNT` 등)이 없어 `ci.yml`은 전부 실패한다 —
   시크릿 구성은 `docs/decisions/0001-deploy-env-and-secret-hardening.md` 참고.
2. `deploy.yml`은 `workflow_dispatch`가 열려 있어 **실수로 프로덕션(`disability-integrated-care`)에
   배포될 수 있다.** 이 트리거를 어떻게 다룰지 먼저 정해야 한다.
3. `ci.yml`의 Firestore Rules 스텝은 과거 false-green 이력이 있다(rules 테스트 0건 실행 후 통과).
   켜기 전에 `npm run test:rules:ci` 경로로 교체되었는지 확인한다.

---
name: deploy
description: 로컬 Firebase CLI 배포 — 긴급 폴백 절차 (표준 배포는 master 머지 → GitHub Actions, /deploy-gh-actions 참고)
---

# 통합 배포 (Deploy) 워크플로우 — 로컬 폴백

> 선행 규칙: [deploy-guard](../rules/deploy-guard.md) — 검증 없이 배포하지 않는다.

## 표준 경로는 GitHub Actions다

**`master` 머지가 `ci.yml` 통과 후 `deploy.yml`로 프로덕션에 자동 배포된다** (ADR-0006 완료,
2026-08-08). 절차·상태 확인은 [deploy-gh-actions](deploy-gh-actions.md)와 OPERATIONS.md §0.

## 폴백 경로: 로컬 Firebase CLI

아래 절차는 **긴급 폴백**이다. 로컬 배포는 일시적이라 — `master`가 CI/CD의 정본이므로 다음
`master` 배포가 그 위에 덮어쓴다 — 반드시 5번(master 반영)까지 끝내야 확정된다.

1. 배포 전 검증 (deploy-guard 순서):
// turbo
```bash
npm run type-check
```
// turbo
```bash
npm run lint
```
// turbo
```bash
npm run build
```

2. Hosting + Firestore 인덱스 배포:
```bash
npx firebase-tools deploy --only hosting,firestore:indexes --project disability-integrated-care
```

3. Functions 배포 (변경이 있을 때):
```bash
npx firebase-tools deploy --only functions --project disability-integrated-care
```

4. **Functions 배포 후 Cloud Run invoker 바인딩 재확인** — callable 함수에 `allUsers`/`roles/run.invoker`가
   없으면 브라우저에서 CORS 에러로 나타난다. 배포 로그의 invoker 경고를 그냥 넘기지 않는다.

5. 같은 변경을 `master`에 반영 (**필수** — master가 정본이며, 반영하지 않으면 다음 master
   배포가 로컬 배포를 덮어쓴다. master 푸시 자체가 CI를 거쳐 재배포를 일으킨다는 점도 인지할 것):
```bash
git push origin master
```

## 부분 배포

| 대상 | 명령 |
|------|------|
| Hosting만 | `npm run build` 후 `npx firebase-tools deploy --only hosting` |
| Functions만 | `cd functions && npm run build` 후 `npx firebase-tools deploy --only functions[:함수명]` |
| Rules만 | `/deploy-rules` 워크플로우 (dry-run 포함) |

## 배포 후

- 문서 갱신: 업데이트 소식(`src/lib/releaseNotes.ts`)·FAQ(`src/lib/faqData.ts`), `장애인통합돌봄앱_구현계획서.md` 히스토리.
- 문제 발생 시 → `/rollback` 워크플로우, `ROLLBACK.md`.

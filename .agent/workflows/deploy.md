---
name: deploy
description: 배포 파이프라인 — 로컬 Firebase CLI로 직접 배포한다 (GitHub Actions 자동 배포 경로는 없음)
---

# 통합 배포 (Deploy) 워크플로우

> 선행 규칙: [deploy-guard](../rules/deploy-guard.md) — 검증 없이 배포하지 않는다.

## 표준 경로: 로컬 Firebase CLI

이 프로젝트에는 GitHub Actions 자동 배포 경로가 **없다**. `origin`은 백업용이고 Actions가 꺼져 있어
**푸시만으로는 아무것도 배포되지 않는다** ("푸시함 ≠ 배포됨"). 아래 명령을 직접 실행해야 배포가 끝난다.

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

5. `master`를 백업 레포에 반영 (선택, 배포와 무관):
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

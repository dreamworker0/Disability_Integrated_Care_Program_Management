---
name: deploy-gh-actions
description: 로컬 빌드 대신 GitHub Actions를 통한 Firebase 자동 배포(CI/CD) 파이프라인을 구축하고 점검하는 워크플로우
---

# GitHub Actions 배포 자동화 세팅

이 워크플로우는 `firebase deploy`를 로컬에서 수행하는 대신, GitHub 코드 푸시 시점에 자동으로 빌드 및 배포가 이루어지도록 환경을 설정합니다.

## 1. 사전 요구사항 점검

터미널에서 사용자가 Firebase CLI에 올바르게 로그인되어 있고 권한이 있는지 확인합니다.

```bash
# turbo
firebase login:ci
```

> **사용자 조치**: 위 명령어를 실행하여 출력된 토큰을 복사한 뒤, GitHub Repository Settings -> Secrets and variables -> Actions 에 `FIREBASE_TOKEN`이라는 이름으로 등록해주세요.

## 2. GitHub Actions Workflow 파일 생성

프로젝트 루트에 `.github/workflows/firebase-hosting-merge.yml` 파일을 자동 생성합니다.

```javascript
// turbo
const fs = require('fs');
const path = require('path');

const dir = path.join(process.cwd(), '.github', 'workflows');
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const content = `name: Deploy to Firebase Hosting on merge
'on':
  push:
    branches:
      - main
jobs:
  build_and_deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm run build
      - uses: FirebaseExtended/action-hosting-deploy@v0
        with:
          repoToken: '\${{ secrets.GITHUB_TOKEN }}'
          firebaseServiceAccount: '\${{ secrets.FIREBASE_SERVICE_ACCOUNT }}'
          channelId: live
          projectId: your-project-id # 프로젝트 ID로 변경 필요
        env:
          FIREBASE_CLI_PREVIEWS: hostingchannels
`;

fs.writeFileSync(path.join(dir, 'firebase-hosting-merge.yml'), content);
console.log('GitHub Actions 워크플로우 파일 생성 완료!');
```

## 3. 환경변수(.env) 주입 안내

GitHub Actions 환경에서는 로컬의 `.env` 파일이 없으므로 빌드 실패가 발생할 수 있습니다.
다음 환경변수들을 GitHub Actions Secrets에 등록하도록 사용자에게 안내합니다:
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- 등 Firebase 설정 값들

## 4. 커밋 및 푸시

설정이 완료되면 `.github` 폴더를 커밋하고 푸시하여 파이프라인 트리거를 확인합니다.

```bash
git add .github/workflows/
git commit -m "chore: add github actions deployment workflow"
git push
```

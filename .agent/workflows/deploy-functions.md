---
description: Cloud Functions만 Firebase에 배포
---

// turbo-all

> ⚠️ **반드시 Node 22 LTS를 사용해야 합니다.** `functions/package.json`의 engines가 Node 22를 요구합니다.

1. Activate fnm + Switch to Node 22 LTS:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22
```
Working directory: `.`

2. Verify Environment Variables (환경변수 검증):
   - **지시사항**: `functions/.env` 파일이 존재하는지, 그리고 `TOSS_SECRET_KEY` 등 필수 환경변수가 세팅되어 있는지 확인합니다. 누락된 경우 배포를 중단하고 사용자에게 알려주세요.
```powershell
if (Test-Path "functions/.env") { Write-Host "functions/.env exists" } else { Write-Error "functions/.env is missing!" }
```
Working directory: `.`

3. Verify Node version (반드시 v22.x 확인):
```
node --version
```
Working directory: `.`

3. Deploy Cloud Functions:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22; firebase deploy --only functions
```
Working directory: `.`
⚠️ exit code 1로 실패하면 최대 2회 재시도한다.

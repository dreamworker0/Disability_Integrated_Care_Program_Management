---
description: 문서 갱신 및 GitHub Actions를 통한 프로덕션 배포 파이프라인 트리거
---

> 📋 **배포 전 체크리스트**: 실행 전에 작업했던 내역과 에러가 없는지 최종 확인한다.
> 💡 **현재 배포 방식**: 이 프로젝트는 GitHub Actions를 통해 CI/CD가 구축되어 있습니다. `main` 브랜치에 코드를 푸시하면 자동으로 빌드 및 Firebase 배포(Hosting, Functions, Rules)가 진행됩니다.

// turbo-all

### --- [STEP 1: 프리-배포 문서화 과정] ---

1. Update Documentations 
   - **지시사항**: 에이전트는 본격적인 배포를 시작하기 전, 다음 항목들을 갱신해야 합니다.
     - **사용자 앱 내 알림 문서**: `업데이트 소식`, `자주 하는 질문`, `사용 설명서` (최근 작업 내역 반영)
     - **개발/프로젝트 문서**: `구현계획서.md`, `README.md` (가장 마지막 수정 이후의 개선사항 요약 반영)
   - 작업 내용을 모두 갱신한 후 다음 단계로 넘어갑니다.

### --- [STEP 2: 로컬 빌드 검증 (선택적 안정성 검사)] ---

2. 로컬 환경 검증 (환경 변수 체크)
   - **지시사항**: `functions/.env` 파일 등 필수 환경 변수가 정상적으로 위치하는지 확인합니다. (배포 시 `TOSS_SECRET_KEY` 등이 누락되지 않도록 방지)

3. 로컬 빌드 검증 (사전 에러 체크)
   - **지시사항**: GitHub Actions에서 빌드 실패를 방지하기 위해 로컬에서 린트 및 빌드를 빠르게 검증합니다.
```
npm run lint ; npm run build
```
Working directory: `.`
⚠️ 위 과정에서 에러가 발생하면 배포를 중단하고 에러를 먼저 해결해야 합니다.

### --- [STEP 3: 커밋 및 GitHub 푸시 (CI/CD 트리거)] ---

3. 커밋 생성
   - **지시사항**: 위 문서 갱신이 완료되면 모든 변경점을 스테이징하고 커밋합니다. (커밋 메시지가 필요할 경우 "chore: 배포 전 문서 갱신 및 프로덕션 릴리즈" 사용을 권장)
```
git add . ; git commit -m "chore: 배포 전 문서 갱신 및 프로덕션 릴리즈"
```
Working directory: `.`

4. 원격 저장소 푸시 (배포 트리거)
   - **지시사항**: 코드를 푸시하여 GitHub Actions 워크플로우를 트리거합니다.
```
git push origin main
```
Working directory: `.`

> [!NOTE]
> 푸시가 완료되면 GitHub Repository의 Actions 탭에서 배포 진행 상황을 확인할 수 있습니다.
> Cloud Functions나 Hosting 등 모든 서비스가 자동으로 빌드되어 배포됩니다.

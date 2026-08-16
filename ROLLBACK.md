# 🔄 배포 롤백 전략

> 프로덕션 장애 발생 시 안전하게 이전 상태로 되돌리는 절차.

---

## ⚠️ 먼저 읽을 것 — CI 배포 전환으로 롤백 전제가 바뀌었다 (2026-08-08)

`master` 머지가 프로덕션 배포를 유발한다([ADR-0006](docs/decisions/0006-cloud-migration-deploy-leg.md)).
이 문서의 CLI 절차는 **여전히 유효하지만, 그것만으로는 롤백이 끝나지 않는다.**

**로컬 CLI 롤백은 일시적이다.** `master` 가 CI/CD 의 정본이므로, 로컬에서 이전 버전을 배포해도
**다음 `master` 푸시가 문제 코드를 그대로 다시 배포한다.** 되돌린 상태를 유지하려면 `master`
자체를 되돌려야 한다.

### 그래서 2단계로 한다

| 단계 | 목적 | 수단 | 소요 |
|---|---|---|---|
| **① 즉시 완화** | 사용자 피해를 지금 멈춘다 | Firebase Console 롤백 / 로컬 CLI 재배포 | 수초~수분 |
| **② 영구 고정** | 다음 배포가 되돌리지 않게 한다 | `master` 에 revert 커밋 반영 | 약 12분(CI 8분 + 배포 4분) |

②를 생략하면 롤백이 조용히 풀린다. 가장 흔한 사고 형태다.

### ② 영구 고정 — master revert

```bash
git checkout master && git pull origin master
git revert --no-edit <문제_커밋_해시>     # 여러 개면 여러 개, 또는 <old>..<new>
git push origin master                    # 또는 PR 생성 후 머지
```

푸시하면 `ci.yml` → `deploy.yml` 이 자동으로 돌아 되돌린 코드가 배포된다. **CI 를 통과해야
배포되므로**, revert 로 테스트가 깨지면 배포되지 않는다(그 경우 ①의 완화 상태가 유지된다).

> 급할 때 `master` 에 직접 푸시하는 것은 허용된다. 다만 되돌린 커밋도 CI 를 거치므로,
> `**.md`·`docs/**` 만 되돌리는 revert 는 CI 가 돌지 않아 **배포도 되지 않는다**(정상).

### 배포 중이라면

`concurrency: deploy-production`, `cancel-in-progress: false` 로 진행 중 배포는 끊지 않는다.
급히 멈춰야 하면 Actions 에서 실행을 **Cancel** 하되, **부분 배포 상태가 될 수 있음**을
전제하고 이후 전체 재배포로 정합성을 맞춘다.

### 자동 배포 자체를 멈추려면

Actions → `Deploy — 프로덕션 배포` → `⋯` → **`Disable workflow`**. 즉시 자동 배포가 멈추고
로컬 CLI 경로만 남는다. ⚠️ 이 비활성은 **리포 설정에만 있고 워크플로 파일에는 없다** —
저장소를 클론해 파일만 봐서는 알 수 없으니, 껐다면 팀에 공유하고 복구 시 다시 켠다.

---

## 장애 시 롤백 순서

> **Rules → Functions → Hosting** 순서로 롤백한다.
> 데이터 접근 규칙이 가장 먼저 안전해야 하고, 프론트엔드는 마지막에 복구한다.

```
1. Firestore/Storage Rules 롤백  (데이터 보호 최우선)
2. Cloud Functions 롤백           (서버 로직 복구)
3. Hosting 롤백                   (프론트엔드 복구)
```

---

## 1. Firebase Hosting 롤백

### 방법 A: Firebase Console (가장 빠름)
1. [Firebase Console](https://console.firebase.google.com) → Hosting
2. **릴리즈 기록**에서 이전 버전 옆 `⋮` 클릭
3. **"롤백"** 선택 → 즉시 반영 (캐시 무효화 포함)

### 방법 B: CLI
```bash
firebase hosting:rollback --project disability-integrated-care
```

### 방법 C: 이전 커밋으로 재배포
```bash
git log --oneline -5                    # 이전 정상 커밋 확인
git checkout <commit-hash>              # 해당 커밋으로 이동
npm run build                           # 빌드
firebase deploy --only hosting          # Hosting만 배포
git checkout master                     # 원래 브랜치로 복귀
```

---

## 2. Cloud Functions 롤백

### 방법 A: 이전 커밋에서 재배포 (추천)
```bash
git log --oneline -5                    # 이전 정상 커밋 확인
git checkout <commit-hash>              # 해당 커밋으로 이동
cd functions && npm ci && npm run build # 의존성 설치 + 빌드
cd .. && firebase deploy --only functions --project disability-integrated-care
git checkout master                     # 원래 브랜치로 복귀
```

### 방법 B: GCP Console에서 트래픽 전환
1. [Cloud Console](https://console.cloud.google.com) → Cloud Functions
2. 해당 함수 선택 → **수정 버전** 탭
3. 이전 버전으로 트래픽 100% 전환

### 특정 함수만 롤백
```bash
# 특정 함수만 재배포
firebase deploy --only functions:ocrDocument,functions:joinOrganization
```

---

## 3. Firestore Rules 롤백

### 방법 A: Firebase Console (가장 빠름)
1. Firebase Console → Firestore → **규칙** 탭
2. **규칙 기록** 클릭 → 이전 버전 선택
3. **되돌리기** 버튼

### 방법 B: Git에서 이전 규칙 복원
```bash
git log --oneline -- firestore.rules    # 이전 정상 버전 확인
git checkout <commit-hash> -- firestore.rules
firebase deploy --only firestore:rules --project disability-integrated-care
```

### Storage Rules도 동일
```bash
git checkout <commit-hash> -- storage.rules
firebase deploy --only storage --project disability-integrated-care
```

---

## 4. 배포 전 체크리스트

배포 전에 아래 항목을 확인하여 롤백 필요성을 최소화한다:

**CI 가 이미 강제하는 것** — 아래는 `ci.yml` 이 PR·master 푸시마다 자동 검증하므로 손으로
확인할 필요가 없다. 초록이 아니면 애초에 배포되지 않는다:

- lint · 타입 검사(프론트/functions) · 빌드 · 단위 테스트 + **커버리지 임계값** ·
  Functions 테스트 · **Firestore Rules 에뮬레이터** · E2E · 인증 E2E · 번들 크기

**사람이 판단할 것** — CI 가 대신해 줄 수 없는 것들:

- [ ] **이 머지가 지금 배포돼도 되는 시점인가** (이용 시간대·기관 업무 시간 고려)
- [ ] Firestore Rules 변경 시 → 격리 규칙이 의도대로인지 검토. 규칙만 먼저 좁게 내보내려면
      `Run workflow` → `scope: functions-rules-indexes` 로 분리 배포한다
- [ ] 스키마·데이터 마이그레이션을 동반하는가 → 롤백 시 데이터가 되돌아가지 않음을 인지
- [ ] `ENV_FILE`·Secret Manager 값을 함께 바꿔야 하는가 (OPERATIONS.md 5.1)

> **💡 Tip**: `master` 머지가 곧 배포다. 되돌릴 때도 **`master` 를 되돌려야** 영구적이다 —
> 로컬 CLI 롤백만 하면 다음 `master` 푸시에 다시 문제 코드가 나간다(문서 맨 위 참고).

---

## 5. 장애 대응 커뮤니케이션

| 단계 | 행동 |
|------|------|
| **감지** | Sentry 알림 또는 사용자 피드백으로 장애 확인 |
| **판단** | Cloud Functions 로그 확인 (`/logs` 워크플로우) · GitHub Actions 에서 **최근 배포 실행**과 그 커밋 확인 |
| **① 즉시 완화** | 위 순서(Rules → Functions → Hosting)에 따라 Console/CLI 로 되돌린다 |
| **확인** | 서비스 정상 동작 확인 (주요 기능 수동 테스트) |
| **② 영구 고정** | **`master` 에 revert 반영** — 이걸 빼면 다음 배포에 문제 코드가 다시 나간다 |
| **원인 분석** | 원인 파악 후 수정 → PR → 머지(= 재배포) |

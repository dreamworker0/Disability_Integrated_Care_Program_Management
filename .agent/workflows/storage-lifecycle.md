---
description: Cloud Storage의 임시 폴더에 쌓이는 데이터에 수명 주기를 설정하여 비용을 절감하는 워크플로우 파일
---

# Cloud Storage 자동 삭제(Lifecycle) 설정 워크플로우

> ✅ **2026-08-22 최초 적용** — 이 문서는 오랫동안 "일회성 설정 완료"라고 적혀 있었지만
> **실제로는 한 번도 적용된 적이 없었다.** 그날 확인해 보니 버킷의 수명 주기가 `null` 이었다
> (`temp/`·`ocr_images/` 가 그동안 무제한 누적됐다는 뜻이다). `backups/` 180일 규칙을 더해
> 두 규칙을 그때 처음 걸었다 — 배경은 [ADR-0008](../../docs/decisions/0008-dashboard-batch-read-cost.md).
>
> **적용 명령의 성공 메시지도 믿지 말 것.** `storage-lifecycle.json` 이 예전에
> `{"lifecycle": {"rule": [...]}}` 형태였는데, gsutil·gcloud 가 기대하는 것은 래퍼 없는
> **`{"rule": [...]}`** 다. 래퍼가 있으면 적용 명령이 `Completed 1` 로 성공을 보고하고도
> 규칙은 하나도 걸리지 않는다 — 2026-08-22 에 실제로 이 일이 벌어졌고, 파일을 올바른
> 형태로 고친 뒤에야 적용됐다. 그래서 반드시 **3번 확인 명령의 출력**을 근거로 삼는다.
>
> 규칙을 바꾸면 다시 적용해야 한다. 적용은 **기존 규칙을 파일 내용으로 통째 교체**하므로,
> 반드시 이 저장소의 `storage-lifecycle.json` 전체를 그대로 적용할 것 — 일부만 담긴 파일을
> 넣으면 나머지 규칙이 사라진다.

Firebase Cloud Storage는 시간이 지남에 따라 임시 파일들(`temp/`, `exports/` 등)이 누적되어 하드디스크 보관 요금이 증가할 수 있습니다. 
이를 방지하기 위해 생성해놓은 `storage-lifecycle.json` 규칙을 수명 주기에 등록해야 합니다.

이 워크플로우를 실행하려면 먼저 **GCP(Google Cloud CLI)가 설치**되어 있고, 로그인이 되어 있어야 합니다.

1. 터미널(혹은 PowerShell)에서 다음 명령을 실행하여 현재 로그인 상태와 프로젝트를 확인합니다.
```bash
gcloud auth login
gcloud config set project [YOUR_PROJECT_ID]
```

2. 루트 경로에 저장된 `storage-lifecycle.json` 파일을 대상 스토리지 버킷에 적용합니다. 이 프로젝트의 버킷은 `disability-integrated-care.firebasestorage.app` 입니다. (2024년 이후 생성된 Firebase 프로젝트는 `.appspot.com` 이 아닌 `.firebasestorage.app` 을 기본 버킷으로 씁니다.)
```bash
gsutil lifecycle set storage-lifecycle.json gs://[YOUR_BUCKET_NAME]
```

`gsutil` 이 없으면 gcloud 로도 된다(2026-08-22 에 이 경로로 적용했다). PowerShell 에서는
한 줄로 실행한다:

```bash
gcloud storage buckets update gs://[YOUR_BUCKET_NAME] --lifecycle-file=storage-lifecycle.json --project [YOUR_PROJECT_ID]
```

3. 올바르게 설정되었는지 다음 명령으로 확인합니다.
```bash
gsutil lifecycle get gs://[YOUR_BUCKET_NAME]
# 또는
gcloud storage buckets describe gs://[YOUR_BUCKET_NAME] --format="default(lifecycle)"
```

**규칙 개수를 눈으로 세라.** `null` 이면 하나도 걸려 있지 않은 것이고, 현재 기대값은 2개다
(`temp/`·`temp_exports/`·`ocr_images/` 30일, `backups/` 180일).

위 명령어들을 통해 30일이 초과한 임시 폴더의 이미지와 180일이 초과한 Firestore 백업 내보내기는
완전히 자동 삭제되어 추가 요금 청구를 막아줍니다. 주 1회 백업 기준으로 약 26세대가 남는다.

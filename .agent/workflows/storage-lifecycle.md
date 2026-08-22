---
description: Cloud Storage의 임시 폴더에 쌓이는 데이터에 수명 주기를 설정하여 비용을 절감하는 워크플로우 파일
---

# Cloud Storage 자동 삭제(Lifecycle) 설정 워크플로우

> ⚠️ **적용 대기 중** — `temp/`·`temp_exports/`·`ocr_images/` 30일 규칙은 이미 프로덕션 버킷에
> 적용돼 있다. 2026-08-22 에 `backups/` 180일 규칙을 추가했으므로(주 1회 Firestore 내보내기가
> 무한 누적되는 것을 막는다 — ADR-0008) **아래 2번 명령을 한 번 더 실행해야** 반영된다.
> `gsutil lifecycle set` 은 기존 규칙을 파일 내용으로 통째 교체하므로, 반드시 이 저장소의
> `storage-lifecycle.json` 전체를 그대로 적용할 것.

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

3. 올바르게 설정되었는지 다음 명령으로 확인합니다.
```bash
gsutil lifecycle get gs://[YOUR_BUCKET_NAME]
```

위 명령어들을 통해 30일이 초과한 임시 폴더의 이미지와 180일이 초과한 Firestore 백업 내보내기는
완전히 자동 삭제되어 추가 요금 청구를 막아줍니다. 주 1회 백업 기준으로 약 26세대가 남는다.

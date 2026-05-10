---
description: FCM 푸시 알림 발송 및 토큰 검증 로컬 테스트 워크플로우
---

# FCM 로컬 테스트 (test-fcm)

이 워크플로우는 클라이언트의 FCM 푸시 알림 수신 상태나 권한, "401 Unauthorized" 등의 에러를 디버깅할 때 사용합니다.

// turbo-all

1. Firebase 로컬 에뮬레이터 실행 (Functions만 실행 시켜도 됨)
```
firebase emulators:start --only functions
```
Working directory: `.`

2. (선택) 로컬에서 푸시 알림 테스트를 위한 스크립트 실행
* `functions/src/` 내에 임시 스크립트를 작성하여 테스트 토큰으로 메세지를 날려볼 수 있습니다.
* 또는, 배포된 Cloud Functions 로그를 확인해 토큰 관련 에러를 디버깅합니다.

> ⚠️ 주의: 클라이언트의 FCM 토큰 발급은 Firebase 클라우드 환경과 통신하므로 인터넷 연결 및 올바른 VAPID Key 세팅이 필요합니다. 401 오류가 발생할 시 `firebase-messaging-sw.js` 및 서비스 워커 등록 스크립트를 확인하세요.

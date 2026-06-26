---
name: secure-coding-guidelines
description: API 키 등 민감한 환경 변수 관리, 외부 API 호출, Rate Limiting, App Check에 대한 보안 가이드라인
---

# Secure Coding Guidelines

## 1. 외부 API 보안 (Client-side 호출 금지)
클라이언트(React/Vite)에서 외부 API(예: Holiday API, 결제 API 등)를 직접 호출하는 것은 원칙적으로 금지됩니다. API 키가 클라이언트에 노출되는 보안 취약점을 방지하기 위해 다음 패턴을 준수해야 합니다.

* **프론트엔드 `.env` 파일**: `VITE_` 접두사가 붙은 환경 변수에 **절대** 외부 API의 시크릿 키를 포함하지 않습니다. 오직 클라이언트 전용(Firebase 퍼블릭 키 등) 정보만 포함합니다.
* **서버사이드 프록시 패턴**: 외부 API 호출이 필요할 경우, Cloud Functions(예: `holidayProxy`)를 만들어 프록시 역할을 하도록 합니다. 클라이언트는 Firebase Functions 엔드포인트만 호출합니다.

## 2. 서버 사이드 환경 변수 관리

### 2.1 일반 환경변수 (`functions/.env`)
Cloud Functions에서 사용할 비밀이 아닌 설정값(프록시 URL 등)은 `functions/.env` 파일에 기록합니다.

* 배포 전에는 반드시 `functions/.env` 파일이 존재하는지 검증해야 합니다.
* `.env` 파일은 `.gitignore`에 등록되어 있습니다.

### 2.2 Secret Manager (`defineSecret`)
유출 시 금전적 피해가 예상되는 키는 **GCP Secret Manager**에 격리합니다:

```ts
// utils/secretParams.ts
import { defineSecret } from "firebase-functions/params";

export const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
export const TOSS_SECRET_KEY = defineSecret("TOSS_SECRET_KEY");
export const ALIMTALK_PROXY_TOKEN = defineSecret("ALIMTALK_PROXY_TOKEN");
```

**주의사항:**
* Secret으로 바인딩된 키는 `functions/.env`에서 **반드시 제거** (중복 시 "overlaps" 400 에러)
* 에뮬레이터용 값은 `functions/.secret.local`에 보관
* 배포 계정에 `Secret Manager Viewer` IAM 역할 필요

## 3. 권한 및 검증 (Authorization)
Cloud Functions(onCall) 등 민감한 데이터를 다루거나 서버사이드 리소스를 조작하는 함수는 다음과 같이 권한을 철저히 검증해야 합니다.
1. 사용자가 로그인 상태인지 (`request.auth` 확인)
2. 해당 사용자가 필요한 권한(Admin, Employee 등)을 가지고 있는지 (Custom Claims 활용)

## 4. App Check (요청 무결성 검증)
사용자가 직접 호출 가능한 모든 `onCall` 함수에는 `enforceAppCheck: true`를 설정하여 봇/스크립트에 의한 무단 호출을 차단합니다.

```ts
export const myFunction = onCall(
    { region: "asia-northeast3", enforceAppCheck: true },
    async (request) => { ... }
);
```

* 프로덕션: reCAPTCHA v3 기반 자동 활성화
* 개발 환경: 디버그 토큰 지원

## 5. Rate Limiting (남용 방지)
사용자가 직접 호출 가능한 모든 API 함수에는 **Rate Limiting을 필수 적용**합니다.

* 인증 사용자: `checkRateLimitByUid` (uid 기반)
* 비인증 엔드포인트: `checkRateLimitByIp` (IP 기반) 또는 이메일 기반
* 한도 정의: `utils/constants.ts`의 `DEFAULT_RATE_LIMITS`
* Remote Config 연동으로 재배포 없이 한도 조정 가능

> 상세 패턴은 [add-rate-limiting 스킬](../skills/add-rate-limiting/SKILL.md) 참고.

## 6. 조직 격리 (Tenant Isolation)
모든 Firestore 쿼리에는 조직 격리 필드(`orgId` 또는 `organizationId`)를 반드시 포함합니다. 컬렉션마다 필드명이 다르므로 [coding-conventions §3.3](coding-conventions.md) 대조표를 확인합니다.

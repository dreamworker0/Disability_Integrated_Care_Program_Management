---
name: secure-coding-guidelines
description: API 키 등 민감한 환경 변수 관리 및 외부 API 호출에 대한 보안 가이드라인
---

# Secure Coding Guidelines

## 1. 외부 API 보안 (Client-side 호출 금지)
클라이언트(React/Vite)에서 외부 API(예: Holiday API, 결제 API 등)를 직접 호출하는 것은 원칙적으로 금지됩니다. API 키가 클라이언트에 노출되는 보안 취약점을 방지하기 위해 다음 패턴을 준수해야 합니다.

* **프론트엔드 `.env` 파일**: `VITE_` 접두사가 붙은 환경 변수에 **절대** 외부 API의 시크릿 키를 포함하지 않습니다. 오직 클라이언트 전용(Firebase 퍼블릭 키 등) 정보만 포함합니다.
* **서버사이드 프록시 패턴**: 외부 API 호출이 필요할 경우, Cloud Functions(예: `holidayProxy`)를 만들어 프록시 역할을 하도록 합니다. 클라이언트는 Firebase Functions 엔드포인트만 호출합니다.

## 2. 서버 사이드 환경 변수 관리
Cloud Functions에서 사용할 환경 변수(예: `TOSS_SECRET_KEY`, `HOLIDAY_API_KEY`)는 `functions/.env` 파일에 기록하여 관리합니다.

* 배포 전에는 반드시 `functions/.env` 파일이 존재하는지 검증해야 하며, 누락될 경우 배포 스크립트에서 사전 차단되도록 설계해야 합니다.

## 3. 권한 및 검증 (Authorization)
Cloud Functions(onCall) 등 민감한 데이터를 다루거나 서버사이드 리소스를 조작하는 함수는 다음과 같이 권한을 철저히 검증해야 합니다.
1. 사용자가 로그인 상태인지 (`request.auth` 확인)
2. 해당 사용자가 필요한 권한(Admin, Employee 등)을 가지고 있는지 (Custom Claims 활용)

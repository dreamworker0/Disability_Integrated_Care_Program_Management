# ADR-0010: 의존성 취약점 — 해소한 것과 의식적으로 안고 가는 것

- **상태**: 부채 (2026-10-23 기록 · 잔여 3종은 상위 패키지 갱신 대기)
- **관련**: 방과후 저장소 ADR-0006(같은 판단을 먼저 내린 기록)

---

## 맥락

2026-10-23 기준 Dependabot 경고 7건이 열려 있었다(High 3 · Moderate 2 · Low 2).
4건은 `@grpc/grpc-js` 하나에서 나왔고, 나머지 3건은 **패치판이 없거나 상위 패키지가 메이저를 올려야만**
풀리는 것들이다. 같은 날 `npm audit` 에는 Dependabot 이 아직 올리지 않은 Storybook Critical 3건도 떠서
pre-push 의 `npm run audit`(Critical 에서 exit 1)가 모든 푸시를 막고 있었다.

## 해소한 권고

### `@grpc/grpc-js` (High 2 · Low 2) — `overrides` 로 1.14.5 이상 강제

- 권고: `getAuthContext` 가 검증되지 않은 인증서를 검증된 것처럼 반환(High), 메서드 핸들러 오류 메시지가
  클라이언트로 전달됨(Low). 패치판은 `1.13.6` · `1.14.5`.
- 남은 사본은 `firebase` → `@firebase/firestore` 가 `~1.9.0` 으로 고정한 `1.9.16`(런타임 의존성으로 분류)과
  `firebase-admin` → `google-gax` 의 `1.14.4` 였다. 최신 `@firebase/firestore@4.19.0` 도 `~1.9.0` 이라
  상위 갱신으로는 풀리지 않는다.
- 루트 `package.json` 의 `overrides` 에 `"@grpc/grpc-js": "^1.14.5"` 를 두어 모든 사본을 `1.14.6` 으로 통일했다.
- 브라우저 번들의 Firestore 는 WebChannel 을 쓰므로 grpc-js 를 싣지 않는다. Node 에서 도는 곳 — Rules 테스트의
  `@firebase/rules-unit-testing`, 관리 스크립트의 `firebase-admin` — 만 영향을 받으며, Rules 에뮬레이터 테스트가
  1.9 → 1.14 교체 뒤에도 통과하는지로 확인한다.
- **재검토**: `@firebase/firestore` 가 grpc-js 범위를 `1.13.6` 이상으로 올리면 이 override 를 지운다.

### Storybook 10.6.1 → 10.6.3 (Critical 3) — 잠금파일만 갱신

- `storybook` · `@storybook/addon-vitest` · `@storybook/addon-mcp` 개발 서버 코드 주입 취약점.
  `^10.6.1` 범위 안의 패치라 `package.json` 은 그대로 두고 잠금파일만 올렸다. 개발 의존성이라 번들 영향 없음.

## 수용하는 잔여 권고

### 1. `braces` (High, 개발 전용) — 패치판 없음

- `firebase-tools` → `chokidar@3` → `braces@3.0.3`. 영향 범위가 `<= 3.0.3` 이고 **3.0.3 이 최신**이라 올릴 판이 없다.
- `chokidar` 를 `overrides` 로 4.x 에 올리는 것도 금지한다. 4.x 는 glob 패턴 감시를 없앤 메이저 변경이라,
  최신 `firebase-tools@15.34.1` 도 아직 `chokidar@^3.6.0` 을 쓰는 에뮬레이터 파일 감시가 깨질 수 있다.
- 취약점은 깊게 중첩된 패턴으로 스택을 소진시키는 DoS 다. 감시 패턴은 우리 `firebase.json` 과 CLI 내부 값뿐이라
  공격자 입력이 들어갈 경로가 없다.

### 2. `@opentelemetry/core` (Moderate, 개발 전용) — 상위 메이저 대기

- `firebase-tools` → `@google-cloud/pubsub@5` → `@opentelemetry/core@1.30.1`. 패치판 `2.8.0` 은 메이저이고,
  pubsub 5.x 최신(5.3.1)도 `^1.30.1` 을 고정한다. 2.x 를 쓰는 것은 pubsub 6.x 뿐인데, 이는 `firebase-tools` 가
  올려야 한다.
- `@opentelemetry/core` 만 2.x 로 강제하면 pubsub 5 가 쓰는 1.x API 와 함께 도는 다른 OpenTelemetry 1.x 패키지가
  어긋난다. 개발 머신의 CLI·에뮬레이터 안에서만 돌고, 취약점(W3C Baggage 헤더 파싱 시 메모리 무한 할당)은
  외부 요청을 받는 서버여야 성립하므로 방치가 낫다.

### 3. `sprintf-js` (functions, Moderate) — 철회된 권고

- `functions/package-lock.json` 의 `sprintf-js@1.0.3`(`argparse@1` 전이, 개발 전용).
  권고 자체가 **철회(Withdrawn Advisory)** 되었고 패치판도 없다. 조치 대상이 아니다.

## 숫자 해석

`npm audit` 은 취약 패키지의 **조상마다 한 건씩** 센다. 위 `braces` 하나가 `chokidar` · `firebase-tools` 까지
High 3건으로 보이는 식이다. 고유 권고 목록으로 판단할 것:

```bash
npm audit --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(Object.keys(JSON.parse(s).vulnerabilities).join('\n')))"
```

## 재검토 조건

- `firebase-tools` 가 `chokidar@4`(또는 braces 제거) · `@google-cloud/pubsub@6` 으로 올라가면 → 일반 업데이트로 정리.
- `@firebase/firestore` 가 grpc-js `>=1.13.6` 을 허용하면 → grpc-js override 제거.
- Dependabot 경고에서 `braces` · `@opentelemetry/core` · `sprintf-js` 는 이 ADR 을 근거로 dismiss 한다.

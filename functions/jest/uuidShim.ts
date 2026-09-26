/**
 * Jest 전용 uuid 대체 모듈 (functions/package.json 의 jest.moduleNameMapper 가 연결한다).
 *
 * functions/package.json 의 overrides("uuid": "$uuid")가 google-gax·gaxios·@google-cloud/storage·
 * teeny-request 의 uuid 까지 v14 로 올리는데, v14 는 ESM 전용이다. 배포 런타임(Node 22)은
 * require(esm) 을 지원해 문제가 없지만, Jest 의 CJS 모듈 로더는 파싱하지 못해
 * 실제 Firestore 경로를 타는 에뮬레이터 테스트가 전부 "Unexpected token 'export'" 로 죽었다
 * (단위 테스트는 firebase-admin 을 mock 해서 드러나지 않았다 — 2026-09-26 발견).
 *
 * 위 의존성들과 submitOrgApplication 이 쓰는 것은 v4 하나뿐이다 — 다른 export 가 필요해지면 여기 추가한다.
 */
import { randomUUID } from "node:crypto";

export const v4 = (): string => randomUUID();

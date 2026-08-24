/**
 * computeDashboardStats — 대시보드 통계 배치 계산 스케줄러
 * 실제 로직은 caching/computeDashboardStats.ts의 computeAllDashboardStats()에 위임.
 *
 * 주기: 6시간마다(00·06·12·18시 KST). 2026-08-22 에 비용 때문이라며 하루 1회로 내렸다가
 * 2026-08-24 실측으로 그 근거가 반증돼 되돌렸다(ADR-0008 "진단 철회").
 * 실측 로그가 `records=716, users=16, orgs=2` — 실행당 약 750 문서이고, 6시간 주기라도
 * 하루 3,000 read 로 Firestore 무료 한도(5만/일)의 6% 다. 하루 30원의 진짜 원인은
 * **Cloud Scheduler 잡 요금**(잡 개수당 과금)이었고, 그것은 실행 빈도와 무관하다.
 *
 * 그래도 빈도를 함부로 올리지 말 것(재도입 금지 R8): 매 실행이 네 컬렉션을 전 기간
 * 조회하므로 데이터가 커지면 읽기가 선형으로 늘어난다. 지금은 여유가 크지만 그 여유는
 * 데이터 규모의 함수다. 감시 장치는 computeDashboardStats.ts 의 `docReads=` 로그와
 * 경고선이다 — 추측하지 말고 그 숫자를 본다.
 *
 * 크론을 고정 시각으로 적는 이유: `every 6 hours` 는 배포 시각에 앵커돼 04:59·10:59 처럼
 * 어긋난 시각에 돌았다. 파일만 보고 실행 시각을 알 수 있게 명시한다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { computeAllDashboardStats } from "../caching/computeDashboardStats";

export const computeDashboardStats = onSchedule(
    {
        schedule: "0 */6 * * *", // 00·06·12·18시 KST (timeZone 이 Asia/Seoul 이므로 KST 기준)
        timeZone: "Asia/Seoul",
        retryCount: 1,
        memory: "512MiB",
        timeoutSeconds: 300,
    },
    async function () {
        await computeAllDashboardStats();
    }
);

/**
 * computeDashboardStats — 대시보드 통계 배치 계산 스케줄러
 * 실제 로직은 caching/computeDashboardStats.ts의 computeAllDashboardStats()에 위임.
 *
 * 주기 주의: 매 실행이 organizations/users/beneficiaries/activityRecords 를
 * **전 기간 통째로** 조회한다(실행당 수만 read). 전체 기간이 필요한 이유는
 * computeDashboardStats.ts 주석과 ADR-0008 참고 — 30일 윈도로 줄였다가
 * 전체·기관 활동시간과 전월 지표가 틀어져 되돌린 이력이 있다.
 *
 * 그래서 유일한 비용 레버는 **빈도**다. Firestore 무료 읽기는 5만/일이고,
 * 실행당 문서 수를 N 이라 하면 하루 읽기는 (실행 횟수 × N).
 * 2026-08 시점 N ≈ 2만이라 6시간 주기(=하루 4회, 8만 read)는 무료 한도를
 * 3.4만 초과했고, 초과분이 매일 약 28원으로 고정 청구됐다(ADR-0008).
 * 하루 1회로 내리면 2만 read — 한도 안이다.
 *
 * 올리지 말 것(재도입 금지 R8). 즉시 반영이 필요하면 superAdmin 이
 * refreshDashboardStats onCall 로 수동 갱신한다(신선도 가드 + 레이트 리밋 있음).
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { computeAllDashboardStats } from "../caching/computeDashboardStats";

export const computeDashboardStats = onSchedule(
    {
        schedule: "0 5 * * *", // 매일 05:00 KST — 사용자가 없는 시간대
        timeZone: "Asia/Seoul",
        retryCount: 1,
        memory: "512MiB",
        timeoutSeconds: 300,
    },
    async function () {
        await computeAllDashboardStats();
    }
);

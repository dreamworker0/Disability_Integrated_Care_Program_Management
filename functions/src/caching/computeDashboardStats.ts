import { getFirestore } from "firebase-admin/firestore";
import {
    buildDashboardStats,
    DashboardSourceDocument,
    ParsedData,
} from "./dashboard/builder";

/**
 * 실행당 읽은 문서 수 경고선.
 *
 * Firestore 무료 읽기는 5만/일이다. 이 배치는 6시간 주기(하루 4회)이므로 실행당 1만이면
 * 하루 4만 — 백업 내보내기(주 1회, 문서당 1 read)와 사용자 트래픽 몫까지 감안한 실질 상한이다.
 * 2026-08 실측은 실행당 약 750 문서(`records=716, users=16, orgs=2`)로 이 값의 13분의 1 이다.
 *
 * 처음에는 3만으로 뒀는데, 실규모의 40배라 영구히 울리지 않는 장식이었다(ADR-0008 진단 철회).
 * 경고선은 "언젠가 넘을 수 있는 값"이어야 의미가 있다. 이 경고가 뜨면 빈도 조절로는
 * 부족하다는 뜻이므로 월별 롤업 아카이브(ADR-0005 다음 단계)를 착수한다.
 */
const READ_WARN_THRESHOLD = 10_000;

/**
 * SuperAdmin 대시보드 통계를 배치 계산하여 system/ 문서에 캐싱.
 * 활동기록은 전체 기간을 조회해 전체/기관 활동시간과 전월 통계를 정확히 계산한다.
 * 스냅샷 역직렬화(parsing) 비용을 1회로 줄이고, 서브모듈(builder)로 위임한다.
 *
 * 저장 경로:
 *   - system/dashboardStats       (카운터 & 요약)
 *   - system/dashboardTimeSeries  (30일 시계열 & 분포)
 *   - system/dashboardOrgRankings (조직별 데이터)
 *
 * 전 기간 조회를 30일 윈도로 줄이지 말 것 — 전체·기관 활동시간과 전월 지표가
 * 틀어진다(회귀 테스트: computeDashboardStats.test.ts, 재도입 금지 R11, ADR-0008).
 * 읽기량은 빈도로 조절한다(6시간 주기 — computeDashboardStatsScheduler.ts).
 * 단, 하루 30원 고정 청구의 원인은 이 배치가 아니라 Cloud Scheduler 잡 요금이었다
 * — 잡 개수당 과금이라 실행 빈도와 무관하다(ADR-0008).
 */
export async function computeAllDashboardStats(): Promise<void> {
    const startTime = Date.now();
    const db = getFirestore();

    // 1. 컬렉션 병렬 조회
    const [
        orgSnap,
        userSnap,
        recordSnap,
        beneficiarySnap,
    ] = await Promise.all([
        db.collection("organizations").get(),
        db.collection("users").get(),
        db.collection("activityRecords").get(),
        db.collection("beneficiaries").get(),
    ]);

    // 대기 신청 = 승인 전 organizations 문서. 예전에는 레거시 orgApplications 컬렉션을 셌는데,
    // 기관 신청은 submitOrgApplication 이 organizations(status:'pending')로 만들고 orgApplications 에는
    // 아무도 쓰지 않아 이 지표가 늘 0 이었다(2026-11 P1 점검). organizations 는 위에서 이미 전부
    // 읽었으므로 추가 조회 없이 센다 — 클라이언트 getPendingOrganizationsCount 와 같은 기준이다.
    const pendingAppsCount = orgSnap.docs.filter(d => d.data()?.status === "pending").length;

    // 2. 메모리 상으로 1회 파싱하여 O(N) 순회 준비 (역직렬화 비용 최소화)
    const parsedData: ParsedData = {
        orgs: orgSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        users: userSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        records: recordSnap.docs.map(d => ({ id: d.id, ...d.data() })),
        totalRecordsCount: recordSnap.docs.length,
        beneficiaries: beneficiarySnap.docs.map(d => ({ id: d.id, ...d.data() })),
        pendingAppsCount,
    };

    // 2-1. 기관별 통계용 사전 버킷팅.
    // buildDashboardStats 는 orgFilterId 로 각 컬렉션을 필터링하므로, 기관마다 전체 배열을 재순회하면
    // O(기관수 × 전체문서수) 가 된다. 큰 배열을 orgId 로 미리 버킷팅해
    // 기관별 호출에는 해당 기관 문서만 넘긴다.
    const bucketBy = (
        arr: DashboardSourceDocument[],
        keyOf: (data: DashboardSourceDocument) => string | undefined,
    ): Map<string, DashboardSourceDocument[]> => {
        const m = new Map<string, DashboardSourceDocument[]>();
        for (const d of arr) {
            const k = keyOf(d);
            if (!k) continue;
            const list = m.get(k);
            if (list) list.push(d); else m.set(k, [d]);
        }
        return m;
    };
    const usersByOrg = bucketBy(parsedData.users, d => d.organizationId);
    const recordsByOrg = bucketBy(
        parsedData.records,
        d => d.organizationId || d.orgId,
    );
    const benByOrg = bucketBy(parsedData.beneficiaries, d => d.organizationId || d.orgId);

    // 3. 글로벌 통계 생성
    const allStats = buildDashboardStats(parsedData, null, startTime);
    
    const writeChunks: {docRef: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData}[] = [];
    writeChunks.push({ docRef: db.doc("system/dashboardStats"), data: allStats.dashboardStats });
    writeChunks.push({ docRef: db.doc("system/dashboardTimeSeries"), data: allStats.dashboardTimeSeries });
    writeChunks.push({ docRef: db.doc("system/dashboardOrgRankings"), data: allStats.dashboardOrgRankings });

    // 4. 각 승인된 기관별 통계 생성 (버킷팅한 부분 집합만 넘겨 전체 재순회 회피)
    const approvedOrgs = allStats.dashboardOrgRankings.topOrgs;
    for (const org of approvedOrgs) {
        const orgParsed: ParsedData = {
            orgs: parsedData.orgs,
            users: usersByOrg.get(org.id) ?? [],
            records: recordsByOrg.get(org.id) ?? [],
            beneficiaries: benByOrg.get(org.id) ?? [],
            totalRecordsCount: recordsByOrg.get(org.id)?.length ?? 0,
            pendingAppsCount: parsedData.pendingAppsCount,
        };
        const orgStats = buildDashboardStats(orgParsed, org.id, startTime);
        writeChunks.push({ docRef: db.doc(`system/dashboardStats_${org.id}`), data: orgStats.dashboardStats });
        writeChunks.push({ docRef: db.doc(`system/dashboardTimeSeries_${org.id}`), data: orgStats.dashboardTimeSeries });
    }

    // 5. 배치 쓰기 처리
    const chunkLimit = 400;
    for (let i = 0; i < writeChunks.length; i += chunkLimit) {
        const chunk = writeChunks.slice(i, i + chunkLimit);
        const batch = db.batch();
        chunk.forEach(w => batch.set(w.docRef, w.data));
        await batch.commit();
    }

    // 실제 읽은 문서 수. 청구서가 아니라 로그에서 비용 추세가 보이게 남긴다
    // (count() 집계 쿼리는 1 read 로 계산).
    const docReads = orgSnap.docs.length
        + userSnap.docs.length
        + recordSnap.docs.length
        + beneficiarySnap.docs.length
        + 1;

    const elapsed = Date.now() - startTime;
    console.log(`[computeDashboardStats] 완료: ${elapsed}ms, orgs=${allStats.dashboardStats.approvedOrgs}, records=${allStats.dashboardStats.totalRecords}, users=${allStats.dashboardStats.totalUsers}, dbWrites=${writeChunks.length}, docReads=${docReads}`);

    if (docReads > READ_WARN_THRESHOLD) {
        console.warn(`[computeDashboardStats] 읽기 ${docReads}건 — 경고선 ${READ_WARN_THRESHOLD} 초과. 6시간 주기(하루 4회)면 하루 ${docReads * 4}건으로 Firestore 무료 한도(5만/일)에 접근한다. 월별 롤업 아카이브(ADR-0005)를 착수할 시점이다.`);
    }
}

/**
 * 진단 스크립트(READ-ONLY) — 퇴사·비활성인데 Auth 회수가 빠진 계정을 찾는다.
 *
 * ## 왜 필요한가
 *
 * 퇴사·비활성의 실제 회수(claims 초기화 + refresh token 폐기 + Auth 계정 disable)는
 * disableUser 콜러블만 한다. 2026-10-18 이전 관리자 편집 폼은 그 호출이 실패해도 오류를 삼키고
 * users.status 만 기록했다. 그래서 화면에는 '퇴사'로 보이지만 로그인할 수 있는 계정이 남았을 수 있다.
 * claims 는 #80 이후 setCustomClaims 트리거가 status 를 따라가지만, 그 전에 퇴사 처리된 문서는
 * 다음 쓰기가 있을 때까지 claims 가 남는다. 편집 폼은 고쳤고(PR #81), 이 스크립트는 이미 남은 계정의
 * **규모부터 센다**. 쓰기는 하지 않는다.
 *
 * 판정은 `lib/revokedAccountScan.ts` 에 있다:
 *   - auth-enabled       Auth 계정이 열려 있다 → 로그인 가능 (조치 필요)
 *   - claims-remain      role/orgId claims 가 남아 있다 → rules 통과 (조치 필요)
 *   - tokens-not-revoked 차단 시점 이후로 refresh token 폐기 흔적이 없다 (추정, 참고)
 *     Auth 계정이 disable 돼 있으면 토큰 갱신이 거부되므로 실질 위험은 낮다.
 *
 * ## 무엇을 읽나 (개인정보)
 *
 * users 문서는 status·organizationId·disabledAt·resignedAt 만 select 한다. Auth 에서는
 * disabled·customClaims·tokensValidAfterTime 만 쓴다. 출력에는 uid 와 기관 ID 만 찍고
 * 이름·이메일은 찍지 않는다. 파일도 남기지 않는다.
 *
 * ## 실행
 *
 *   npm run diagnose:revoked-accounts
 *   npm run diagnose:revoked-accounts -- --org=<orgId>       # 특정 기관만
 *   npm run diagnose:revoked-accounts -- --fail-on-gap       # 조치 필요 계정이 있으면 exit 1
 *
 * 인증: gcloud ADC. 대상 프로젝트 고정·자격증명 대조는 scripts/lib/adminApp.ts 가 담당한다.
 *
 * ## 찾은 뒤에는
 *
 * 해당 직원에게 disableUser 를 다시 적용하면 된다. 직원 관리 목록의 '비활성화' 버튼이 이 콜러블을
 * 부르는데, 이때 status 는 'disabled' 로 바뀐다. 퇴사 표시를 유지하려면 그 뒤 편집 폼에서
 * '퇴사'로 다시 저장한다. 이제 편집 폼은 disableUser 가 성공해야만 저장된다.
 */
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import {
    ACTIONABLE_GAPS,
    findRevocationGaps,
    toDateOrNull,
    type RevocationGap,
} from './lib/revokedAccountScan';

const app = initAdminApp();
const db = getFirestore(app);
const auth = getAuth(app);

function getArg(name: string): string | undefined {
    const hit = process.argv.find(a => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
}
const ONLY_ORG = getArg('org');
const FAIL_ON_GAP = process.argv.includes('--fail-on-gap');

/** getUsers 한 번에 넘길 수 있는 최대 식별자 수 */
const AUTH_BATCH = 100;

interface Finding {
    uid: string;
    orgId: string;
    status: string;
    gaps: RevocationGap[];
}

async function main() {
    // organizationId 필터는 클라이언트에서 건다 — status in + organizationId == 조합의 색인 유무에
    // 진단이 좌우되지 않게 한다. 차단 상태 문서 수는 많지 않다.
    const snap = await db.collection('users')
        .where('status', 'in', ['disabled', 'resigned'])
        .select('status', 'organizationId', 'disabledAt', 'resignedAt')
        .get();

    const docs = snap.docs
        .map(d => ({ uid: d.id, data: d.data() }))
        .filter(d => !ONLY_ORG || d.data.organizationId === ONLY_ORG);

    console.log(`\n차단 상태(disabled·resigned) users 문서: ${docs.length}건${ONLY_ORG ? ` (기관 ${ONLY_ORG})` : ''}`);

    const authByUid = new Map<string, UserRecord>();
    let missingAuth = 0;
    for (let i = 0; i < docs.length; i += AUTH_BATCH) {
        const batch = docs.slice(i, i + AUTH_BATCH);
        const result = await auth.getUsers(batch.map(d => ({ uid: d.uid })));
        result.users.forEach(u => authByUid.set(u.uid, u));
        missingAuth += result.notFound.length;
    }

    const findings: Finding[] = [];
    for (const { uid, data } of docs) {
        const record = authByUid.get(uid);
        const gaps = findRevocationGaps(
            {
                status: data.status,
                disabledAt: toDateOrNull(data.disabledAt),
                resignedAt: toDateOrNull(data.resignedAt),
            },
            record
                ? {
                    disabled: record.disabled,
                    customClaims: record.customClaims ?? null,
                    tokensValidAfterTime: record.tokensValidAfterTime ?? null,
                }
                : null,
        );
        if (gaps.length > 0) {
            findings.push({
                uid,
                orgId: typeof data.organizationId === 'string' ? data.organizationId : '(없음)',
                status: String(data.status),
                gaps,
            });
        }
    }

    const actionable = findings.filter(f => f.gaps.some(g => ACTIONABLE_GAPS.has(g)));
    const infoOnly = findings.filter(f => !f.gaps.some(g => ACTIONABLE_GAPS.has(g)));

    console.log(`Auth 계정 없음(문서만 있는 사용자 — 회수 대상 아님): ${missingAuth}건`);
    console.log(`\n🔴 조치 필요 (로그인 가능 또는 claims 잔존): ${actionable.length}건`);
    for (const f of actionable) {
        console.log(`   ${f.uid}  기관=${f.orgId}  status=${f.status}  [${f.gaps.join(', ')}]`);
    }
    console.log(`\n🟡 참고 (Auth 계정은 잠김, 토큰 폐기 흔적만 없음): ${infoOnly.length}건`);
    for (const f of infoOnly) {
        console.log(`   ${f.uid}  기관=${f.orgId}  status=${f.status}  [${f.gaps.join(', ')}]`);
    }
    if (findings.length === 0) console.log('\n✅ 차단 상태 계정은 모두 Auth 쪽 회수가 반영돼 있다.');
    console.log('');

    if (FAIL_ON_GAP && actionable.length > 0) process.exit(1);
}

main().catch((err: unknown) => {
    console.error('진단 실패:', err);
    process.exit(1);
});

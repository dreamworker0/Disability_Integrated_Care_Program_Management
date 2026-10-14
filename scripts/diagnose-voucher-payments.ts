/**
 * 진단 스크립트(READ-ONLY) — 바우처 결제의 취소 행 형태와 중복 저장 실태를 센다. 쓰기 없음.
 *
 * 주간활동 앱에서 2026-10-09 에 확인된 두 문제가 이 저장소에도 있는지 실데이터로 확인한다.
 *   1) 취소 행의 형태 — 원결제 행 자체(양수, 결제구분만 취소)인가, 원결제와 별도의 차감 행인가.
 *      규칙(취소를 빼느냐·짝짓느냐·제외만 하느냐)은 이 결과를 보고 정한다.
 *   2) 같은 결제가 두 번 이상 저장된 문서(업로드 중복) — 기관×월별로 센다.
 *
 * 판정(지문·취소 여부)은 업로드 중복 차단과 같은 함수(src/lib/voucherPaymentRules.ts)를 쓴다.
 * 이름은 마스킹해서 출력한다.
 *
 * 실행 (PowerShell):
 *   npm run diagnose:vouchers
 *   (gcloud ADC 또는 이 프로젝트의 GOOGLE_APPLICATION_CREDENTIALS 필요)
 */
import { getFirestore } from 'firebase-admin/firestore';
import { initAdminApp } from './lib/adminApp';
import {
  isCancelledPayment,
  voucherPaymentFingerprint,
  voucherSignedMinutes,
} from '../src/lib/voucherPaymentRules';
import { resolveVoucherServiceDate } from '../src/utils/voucherParserUtils';

const db = getFirestore(initAdminApp());

type Doc = { id: string; data: Record<string, unknown> };

function mask(name: unknown): string {
  const s = String(name ?? '');
  return s.length <= 1 ? s : s[0] + '*'.repeat(s.length - 1);
}
const s = (v: unknown) => String(v ?? '');
const isPositive = (pt: unknown) => s(pt) === '정상결제' || s(pt) === '소급결제';
const bucket = (n: number) => (n === 0 ? '0' : n === 1 ? '1' : '2+');
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '0');
function inc(m: Map<string, number>, k: string, by = 1) { m.set(k, (m.get(k) ?? 0) + by); }
function uploadKey(d: Record<string, unknown>): string {
  const at = d.uploadedAt as { toDate?: () => Date } | string | undefined;
  const t = typeof at === 'object' && at?.toDate ? at.toDate().toISOString().slice(0, 16) : s(at ?? d.createdAt).slice(0, 16);
  return `${s(d.uploadedBy).slice(0, 6)}@${t}`;
}

async function main() {
  const snap = await db.collection('voucherPayments').get();
  const docs: Doc[] = snap.docs.map(d => ({ id: d.id, data: d.data() }));
  console.log(`voucherPayments 전체: ${docs.length}건\n`);

  // ── 0. 형상·분포 ─────────────────────────────────────────────
  const ptxst = new Map<string, number>();
  let legacy = 0, withCreatedAt = 0, noYearMonth = 0;
  for (const { data } of docs) {
    inc(ptxst, `${s(data.paymentType) || '(빈값)'} × ${s(data.serviceType) || '(빈값)'}`);
    if ('usedHours' in data || 'providerName' in data || 'targetPersonnel' in data || 'retroactiveReason' in data) legacy++;
    if ('createdAt' in data) withCreatedAt++;
    if (!data.yearMonth) noYearMonth++;
  }
  console.log('[0] 결제구분 × 서비스유형 분포');
  [...ptxst.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`    ${k}: ${n}`));
  console.log(`    레거시 필드명 문서: ${legacy} · createdAt 보유: ${withCreatedAt} · yearMonth 없음: ${noYearMonth}\n`);

  // ── 1. 중복 (기관×월) ─────────────────────────────────────────
  const byOrgMonth = new Map<string, Doc[]>();
  for (const d of docs) {
    const k = `${s(d.data.orgId)}|${s(d.data.yearMonth)}`;
    const arr = byOrgMonth.get(k);
    if (arr) arr.push(d); else byOrgMonth.set(k, [d]);
  }
  console.log('[1] 기관×월별 완전 중복 (지문 = 결제 내용 전체, 업로드 메타·seq 제외)');
  console.log('    org | 월 | 문서 | 고유 | 중복(초과분) | seq포함 고유 | 배수분포 | 업로드 묶음');
  let totalExtra = 0;
  const uniqueDocs: Doc[] = [];
  for (const [k, arr] of [...byOrgMonth.entries()].sort()) {
    const groups = new Map<string, Doc[]>();
    const withSeq = new Set<string>();
    const uploads = new Map<string, number>();
    for (const d of arr) {
      const fp = voucherPaymentFingerprint(d.data);
      const g = groups.get(fp);
      if (g) g.push(d); else groups.set(fp, [d]);
      withSeq.add(fp + '#' + s(d.data.seq));
      inc(uploads, uploadKey(d.data));
    }
    groups.forEach(g => uniqueDocs.push(g[0]));
    const extra = arr.length - groups.size;
    totalExtra += extra;
    const mult = new Map<string, number>();
    groups.forEach(g => inc(mult, `×${g.length}`));
    const [org, ym] = k.split('|');
    console.log(`    ${org} | ${ym} | ${arr.length} | ${groups.size} | ${extra} | ${withSeq.size} | ${JSON.stringify(Object.fromEntries(mult))} | ${JSON.stringify(Object.fromEntries(uploads))}`);
  }
  console.log(`    → 전체 중복 초과분: ${totalExtra}건\n`);

  // ── 2. 취소 행의 형태 (중복 제거한 집합 기준 + 원본 기준) ───────────
  for (const [label, set] of [['중복 제거 후', uniqueDocs], ['원본(중복 포함)', docs]] as const) {
    const cancels = set.filter(d => isCancelledPayment(d.data.paymentType));
    const positives = set.filter(d => isPositive(d.data.paymentType));
    const posKey = new Map<string, Doc[]>();
    for (const p of positives) {
      const sd = resolveVoucherServiceDate(s(p.data.startTime), s(p.data.approvedAt));
      const k = `${s(p.data.orgId)}|${sd}|${s(p.data.beneficiaryName).replace(/\s/g, '')}`;
      const a = posKey.get(k);
      if (a) a.push(p); else posKey.set(k, [p]);
    }
    const signMin = new Map<string, number>(), signAmt = new Map<string, number>();
    const sameMins = new Map<string, number>(), sameStartMins = new Map<string, number>(), sameApproved = new Map<string, number>();
    const order = new Map<string, number>();
    const lines: string[] = [];
    for (const c of cancels) {
      const mins = voucherSignedMinutes(c.data);
      inc(signMin, sign(mins));
      inc(signAmt, sign(Number(c.data.amount) || 0));
      const sd = resolveVoucherServiceDate(s(c.data.startTime), s(c.data.approvedAt));
      const sameDay = posKey.get(`${s(c.data.orgId)}|${sd}|${s(c.data.beneficiaryName).replace(/\s/g, '')}`) ?? [];
      const m1 = sameDay.filter(p => Math.abs(voucherSignedMinutes(p.data)) === Math.abs(mins));
      const m2 = m1.filter(p => s(p.data.startTime) === s(c.data.startTime));
      const m3 = sameDay.filter(p => s(p.data.approvedAt) === s(c.data.approvedAt));
      inc(sameMins, bucket(m1.length));
      inc(sameStartMins, bucket(m2.length));
      inc(sameApproved, bucket(m3.length));
      // 짝 후보가 정확히 1건이면 승인일시 선후를 본다:
      //   취소 행 승인일시 < 정상결제 승인일시 → 취소 행이 원결제 자체, 정상결제는 재결제
      //   취소 행 승인일시 > 정상결제 승인일시 → 정상결제가 원결제, 취소 행은 별도 차감 행
      if (m1.length === 1) {
        const ca = s(c.data.approvedAt), pa = s(m1[0].data.approvedAt);
        inc(order, ca < pa ? '취소가 먼저(원결제 자체형)' : ca > pa ? '취소가 나중(차감 행형)' : '동시각');
      }
      if (label === '중복 제거 후' && lines.length < 40) {
        lines.push(`    ${s(c.data.orgId).slice(0, 6)} ${sd} ${mask(c.data.beneficiaryName)} ${s(c.data.paymentType)} ` +
          `승인=${s(c.data.approvedAt)} 시작=${s(c.data.startTime)} 분=${mins} 금액=${s(c.data.amount)} ` +
          `| 같은날·같은분 정상/소급=${m1.length} (그중 시작시각도 같음=${m2.length})` +
          (m1.length ? ` 짝 승인=${m1.map(p => s(p.data.approvedAt)).join(',')}` : ''));
      }
    }
    console.log(`[2] 취소 행 형태 — ${label}: 취소 ${cancels.length}건 / 정상·소급 ${positives.length}건`);
    console.log(`    시간 부호: ${JSON.stringify(Object.fromEntries(signMin))} · 금액 부호: ${JSON.stringify(Object.fromEntries(signAmt))}`);
    console.log(`    같은 날·같은 이용자·같은 분(分)의 정상/소급: ${JSON.stringify(Object.fromEntries(sameMins))}`);
    console.log(`      └ 시작시각까지 같음: ${JSON.stringify(Object.fromEntries(sameStartMins))}`);
    console.log(`    같은 날·같은 이용자·같은 승인일시의 정상/소급: ${JSON.stringify(Object.fromEntries(sameApproved))}`);
    console.log(`    짝 후보 1건일 때 승인일시 선후: ${JSON.stringify(Object.fromEntries(order))}`);
    if (lines.length) { console.log('    [취소 행 샘플 (최대 40)]'); lines.forEach(l => console.log(l)); }
    console.log('');
  }

  console.log('완료 (읽기 전용 — 어떤 문서도 수정하지 않았습니다)');
}

main().catch(e => { console.error(e); process.exit(1); });

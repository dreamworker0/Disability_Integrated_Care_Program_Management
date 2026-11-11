import { describe, it, expect, vi, beforeEach } from 'vitest';

// 커밋된 배치마다 [op 종류, 키] 목록을 기록한다
type Op = { kind: 'delete' | 'set'; key: string };
const batches: Op[][] = [];
let pending: Op[] = [];
let failOnCommit: number | null = null;

let newId = 0;
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col'),
  doc: vi.fn(() => ({ id: `new-${newId++}` })),
  query: vi.fn((_c, ...wheres: { field: string; val: string }[]) => wheres),
  where: vi.fn((field: string, _op: string, val: string) => ({ field, val })),
  getDocs: vi.fn(async (wheres: { field: string; val: string }[]) => {
    const date = wheres.find(w => w.field === 'date')!.val;
    const ben = wheres.find(w => w.field === 'beneficiaryId')!.val;
    const existing = existingDocs.get(`${date}|${ben}`) ?? 0;
    return {
      docs: Array.from({ length: existing }, (_, i) => ({ ref: { id: `old-${date}-${ben}-${i}`, key: `${date}|${ben}` } })),
    };
  }),
  writeBatch: vi.fn(() => ({
    delete: (ref: { key: string }) => pending.push({ kind: 'delete', key: ref.key }),
    set: (_ref: unknown, data: { date: string; beneficiaryId: string }) =>
      pending.push({ kind: 'set', key: `${data.date}|${data.beneficiaryId}` }),
    commit: async () => {
      if (failOnCommit === batches.length) { pending = []; throw new Error('commit failed'); }
      batches.push(pending);
      pending = [];
    },
  })),
}));
vi.mock('../../../lib/firebase', () => ({ db: {} }));

const existingDocs = new Map<string, number>();

import { replaceByKeyPairsBatch, chunkUnits } from '../../../lib/firestore/batchReplace';

type Item = { date: string; beneficiaryId: string };
const run = (items: Item[]) => replaceByKeyPairsBatch('activityRecords', 'org-1', items, {
  keyFields: ['date', 'beneficiaryId'],
  keyOf: i => [i.date, i.beneficiaryId],
  buildDoc: i => ({ ...i }),
});

/** 커밋된 배치들 기준으로 키별 순증감을 낸다 — 키가 "비는" 상태를 찾는 데 쓴다 */
function emptiedKeys(): string[] {
  const touched = new Map<string, { del: number; set: number }>();
  for (const op of batches.flat()) {
    const t = touched.get(op.key) ?? { del: 0, set: 0 };
    if (op.kind === 'delete') t.del++; else t.set++;
    touched.set(op.key, t);
  }
  return [...touched].filter(([, t]) => t.del > 0 && t.set === 0).map(([k]) => k);
}

beforeEach(() => {
  batches.length = 0;
  pending = [];
  failOnCommit = null;
  existingDocs.clear();
  newId = 0;
});

describe('replaceByKeyPairsBatch — 키 단위 묶음 커밋 (2026-11 감사 P0-3)', () => {
  // 이용자 100명 × 3일, 키마다 기존 문서 2건 + 새 문서 2건 = 키당 4 op, 총 1,200 op
  const items: Item[] = [];
  for (let d = 1; d <= 3; d++) {
    for (let b = 0; b < 100; b++) {
      const date = `2026-10-0${d}`;
      items.push({ date, beneficiaryId: `b${b}` }, { date, beneficiaryId: `b${b}` });
    }
  }

  it('삭제와 그 키의 새 문서가 같은 배치에 들어가고, 배치는 450건 이하다', async () => {
    for (const i of items) existingDocs.set(`${i.date}|${i.beneficiaryId}`, 2);
    await run(items);

    expect(batches.flat()).toHaveLength(1200);
    for (const b of batches) expect(b.length).toBeLessThanOrEqual(450);
    // 키가 두 배치에 걸치지 않는다
    const keyBatch = new Map<string, number>();
    batches.forEach((b, idx) => b.forEach(op => {
      expect(keyBatch.get(op.key) ?? idx).toBe(idx);
      keyBatch.set(op.key, idx);
    }));
  });

  it('두 번째 배치가 실패해도 기존 기록이 삭제만 되고 사라지는 키가 없다', async () => {
    for (const i of items) existingDocs.set(`${i.date}|${i.beneficiaryId}`, 2);
    failOnCommit = 1;

    await expect(run(items)).rejects.toThrow('commit failed');
    expect(batches).toHaveLength(1);
    expect(emptiedKeys()).toEqual([]);
  });
});

describe('chunkUnits', () => {
  const unit = (n: number, kind: 'delete' | 'set' = 'set') => Array.from({ length: n }, () => ({ type: kind }));

  it('단위를 쪼개지 않고 크기 이하로 묶는다', () => {
    const chunks = chunkUnits([unit(3), unit(3), unit(3)], 7);
    expect(chunks.map(c => c.length)).toEqual([6, 3]);
  });

  it('혼자 크기를 넘는 단위는 나누되 쓰기(set)를 삭제보다 먼저 둔다', () => {
    const big = [...unit(4, 'delete'), ...unit(4, 'set')];
    const chunks = chunkUnits([unit(2), big], 5);
    // 앞의 작은 단위는 따로 내보내고, 큰 단위(삭제 4 + 쓰기 4)는 쓰기 4건부터 채운다
    expect(chunks.map(c => c.map(op => op.type[0]).join(''))).toEqual(['ss', 'ssssd', 'ddd']);
  });
});

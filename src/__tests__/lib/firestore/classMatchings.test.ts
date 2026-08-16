import { describe, it, expect } from 'vitest';
import { isEmptyNewMatching } from '../../../lib/firestore/classMatchings';
import type { ClassMatching } from '../../../types/classMatching';

const match = (overrides: Partial<ClassMatching> = {}): ClassMatching => ({
  id: 'temp-123-b1-abc',
  organizationId: 'org1',
  yearMonth: '2026-08',
  group: '',
  beneficiaryId: 'b1',
  staffId: '',
  ...overrides,
});

describe('isEmptyNewMatching — 껍데기 매칭 판별', () => {
  it('반별 매칭 화면이 미배정 이용자에게 만들어 두는 임시 항목은 저장 대상이 아니다', () => {
    expect(isEmptyNewMatching(match())).toBe(true);
    // handleSaveAll 은 temp- ID 를 빈 문자열로 바꿔 넘긴다 — 그 형태도 신규로 본다.
    expect(isEmptyNewMatching(match({ id: '' }))).toBe(true);
  });

  it('내용이 하나라도 있으면 신규여도 저장한다', () => {
    expect(isEmptyNewMatching(match({ group: 'A반' }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffId: 's1' }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffIds: ['s1'] }))).toBe(false);
    expect(isEmptyNewMatching(match({ staffNameOverride: '홍퇴사' }))).toBe(false);
    expect(isEmptyNewMatching(match({ reasonForReducedHours: '병원 진료' }))).toBe(false);
  });

  it('공백만 든 문자열은 내용으로 보지 않는다', () => {
    expect(isEmptyNewMatching(match({ staffNameOverride: '   ' }))).toBe(true);
    expect(isEmptyNewMatching(match({ reasonForReducedHours: '  ' }))).toBe(true);
  });

  // 이 구분이 없으면 "반에서 빼기"가 저장되지 않는다 — 기존 문서는 비어도 기록해야
  // 미배정 처리가 서버에 반영된다.
  it('이미 존재하는 문서는 비어 있어도 저장 대상이다 (미배정 처리 반영)', () => {
    expect(isEmptyNewMatching(match({ id: 'real-doc-id' }))).toBe(false);
    expect(isEmptyNewMatching(match({ id: 'real-doc-id', group: '', staffId: '' }))).toBe(false);
  });

  it('staffIds 가 빈 배열이면 내용 없음으로 본다', () => {
    expect(isEmptyNewMatching(match({ staffIds: [] }))).toBe(true);
  });
});

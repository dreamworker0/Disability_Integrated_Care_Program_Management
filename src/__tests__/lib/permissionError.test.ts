/**
 * isPermissionDenied — 권한 거부 판별 (AI_RULES Rule 2 분기의 입구)
 *
 * 이 판별이 틀리면 권한 오류가 "네트워크 오류" 같은 일반 안내로 뭉개지거나(놓침),
 * 반대로 일반 오류에 토큰 갱신 재시도가 붙는다(오탐). 두 방향을 모두 고정한다.
 */
import { describe, it, expect } from 'vitest';
import { isPermissionDenied } from '../../lib/permissionError';

describe('isPermissionDenied', () => {
  it.each([
    ['Firestore code', { code: 'permission-denied', message: 'x' }],
    ['Functions code', { code: 'functions/permission-denied', message: 'x' }],
    ['code 없이 Firestore 메시지만', new Error('FirebaseError: Missing or insufficient permissions.')],
  ])('%s 를 권한 거부로 판별한다', (_name, err) => {
    expect(isPermissionDenied(err)).toBe(true);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['네트워크 오류', { code: 'unavailable', message: 'Failed to get document because the client is offline.' }],
    ['인증 토큰 만료', { code: 'auth/user-token-expired', message: 'expired' }],
    ['Functions unauthenticated', { code: 'functions/unauthenticated', message: 'x' }],
    ['message 없는 객체', { code: 'not-found' }],
    ['문자열 에러', 'permission denied'],
  ])('%s 는 권한 거부가 아니다', (_name, err) => {
    expect(isPermissionDenied(err)).toBe(false);
  });
});

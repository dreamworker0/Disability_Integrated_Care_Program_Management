/**
 * orgDocumentScreening — 접수 단계 서류 심사 판정 단위 테스트.
 *
 * 이 판정은 **정상 기관의 신청을 막을 수 있는** 유일한 지점이므로,
 * "애매하면 통과(=수동 검토로)" 원칙이 깨지지 않는지를 특히 촘촘히 고정한다.
 */
import { screenOrgDocument } from '../utils/orgDocumentScreening';

const doc = (over: Partial<{ documentType: string | null; uniqueNumber: string | null; extractedName: string | null }> = {}) => ({
  documentType: null,
  uniqueNumber: null,
  extractedName: null,
  ...over,
});

describe('screenOrgDocument — 차단해야 하는 경우', () => {
  it('고유번호도 기관명도 못 읽으면 판독 불가로 접수를 막는다', () => {
    const r = screenOrgDocument(doc(), '햇살복지관');
    expect(r.blocked).toBe(true);
    expect(r.reason).toBe('document_unclear');
    expect(r.message).toContain('고유번호증');
  });

  it('주식회사 서류는 명백한 영리로 접수를 막는다', () => {
    const r = screenOrgDocument(
      doc({ documentType: '사업자등록증', uniqueNumber: '123-81-45678', extractedName: '주식회사 행복테크' }),
      '행복테크',
    );
    expect(r.blocked).toBe(true);
    expect(r.reason).toBe('not_nonprofit');
  });

  it('영리법인 사업자번호(중간 81)면 이름에 표기가 없어도 막는다', () => {
    const r = screenOrgDocument(
      doc({ documentType: '사업자등록증', uniqueNumber: '123-81-45678', extractedName: '행복테크' }),
      '행복테크',
    );
    expect(r.blocked).toBe(true);
    expect(r.reason).toBe('not_nonprofit');
  });
});

describe('screenOrgDocument — 통과시켜야 하는 경우 (애매하면 사람이 본다)', () => {
  it('고유번호증이면 다른 신호와 무관하게 통과', () => {
    const r = screenOrgDocument(
      doc({ documentType: '고유번호증', uniqueNumber: '123-82-45678', extractedName: '어떤단체' }),
      '어떤단체',
    );
    expect(r.blocked).toBe(false);
  });

  it('고유번호증이면 이름에 주식회사가 섞여 있어도 막지 않는다', () => {
    const r = screenOrgDocument(
      doc({ documentType: '고유번호증', uniqueNumber: '123-82-45678', extractedName: '주식회사 표기가 섞인 단체' }),
      '어떤단체',
    );
    expect(r.blocked).toBe(false);
  });

  it('비영리 신호(사회복지·복지관 등)가 있으면 막지 않는다', () => {
    expect(screenOrgDocument(doc({ extractedName: '사회복지법인 햇살' }), '햇살').blocked).toBe(false);
    expect(screenOrgDocument(doc({ extractedName: '햇살복지관' }), '햇살복지관').blocked).toBe(false);
    expect(screenOrgDocument(doc({ extractedName: '사단법인 나눔' }), '나눔').blocked).toBe(false);
  });

  it('기관명만 읽히고 법인격을 알 수 없으면 통과(수동 검토 대상)', () => {
    const r = screenOrgDocument(doc({ extractedName: '중구 통합돌봄센터' }), '중구 통합돌봄센터');
    expect(r.blocked).toBe(false);
  });

  it('신청 기관명과 서류 기관명이 달라도 그 자체로는 막지 않는다', () => {
    // 약칭·오타는 흔하다 — 이름 불일치는 수동 검토 사유지 접수 거부 사유가 아니다.
    const r = screenOrgDocument(
      doc({ documentType: '고유번호증', uniqueNumber: '123-82-45678', extractedName: '재단법인 햇살' }),
      '전혀 다른 이름',
    );
    expect(r.blocked).toBe(false);
  });

  it('비영리 사업자번호(중간 82)는 통과', () => {
    const r = screenOrgDocument(
      doc({ documentType: '사업자등록증', uniqueNumber: '123-82-45678', extractedName: '어떤단체' }),
      '어떤단체',
    );
    expect(r.blocked).toBe(false);
  });

  it('고유번호만 읽히고 기관명을 못 읽어도 통과(판독 불가는 둘 다 없을 때만)', () => {
    const r = screenOrgDocument(doc({ uniqueNumber: '123-82-45678' }), '햇살복지관');
    expect(r.blocked).toBe(false);
  });
});

/**
 * 이용자(beneficiary) 문서를 가리키는 모든 참조 위치 — **단일 진실 공급원**.
 *
 * ## 왜 별도 모듈인가
 *
 * 삭제 가드·진단 스크립트·정리 스크립트·주기 감사가 각자 참조 목록을 들고 있으면 반드시
 * 갈라진다. "가드는 막았는데 정리 스크립트는 못 찾는" 상태가 되고, 새 컬렉션이 생겼을 때
 * 어디를 고쳐야 하는지 아무도 모른다. 목록은 여기 한 곳에만 둔다.
 *
 * ## 이 파일은 아무것도 import 하지 않는다
 *
 * 순수 데이터·순수 함수만 둔다. `../firebase`(웹 SDK)를 끌어오는 순간 firebase-admin 으로
 * 도는 `scripts/`·`functions/` 에서 재사용할 수 없게 된다. "어떤 컬렉션이 이용자를
 * 참조하는가" 는 SDK 와 무관한 사실이므로 여기서 SDK 를 알 필요가 없다.
 *
 * ## 필드명이 컬렉션마다 다르다 — 추측하지 말고 이 표를 보라
 *
 * 기관 격리 필드는 대부분 `orgId` 인데 `classMatchings` 만 `organizationId` 다
 * (CLAUDE.md "다기관 데이터 격리"). 이용자 참조 필드도 `beneficiaryId` 가 표준이지만
 * `activityPlans` 는 실적 입력 경로의 `clientId` 를 함께 쓰고(ADR-0002), `groups` 는
 * 배열(`beneficiaryIds`)이다. `beneficiaryId` 만 grep 하면 세 곳을 놓친다.
 *
 * ## 정책(policy)을 왜 여기 같이 두나
 *
 * "어디가 참조하는가" 와 "그래서 삭제할 때 어떻게 하는가" 가 갈라지면 가드와 정리가
 * 서로 다른 판단을 하게 된다. 참조 한 줄에 정책을 붙여 두면 둘이 같은 표를 읽는다.
 *
 * - `block`   — 보존 대상. 참조가 하나라도 있으면 이용자 하드 삭제를 막고 종결/비활성으로 유도한다.
 * - `cascade` — 부모 없이는 의미가 없고 보존 의무도 없다. 부모보다 **먼저** 지운다.
 * - `unlink`  — 자식이 독립적 가치를 갖는다. 문서는 두고 참조만 제거한다.
 */

/** 참조 필드가 단일 ID 인지 ID 배열인지. */
export type ReferenceShape = 'single' | 'array';

/** 부모(이용자)가 삭제될 때 이 참조를 어떻게 다룰지. */
export type ReferencePolicy = 'block' | 'cascade' | 'unlink';

export interface BeneficiaryReference {
  /** 최상위 컬렉션 이름 */
  collection: string;
  /** 이용자 문서 ID 를 담는 필드명 */
  field: string;
  shape: ReferenceShape;
  /** 이 컬렉션의 기관 격리 필드명 — 컬렉션마다 다르다 */
  orgField: 'orgId' | 'organizationId';
  /** 사람이 읽는 이름 (경고 문구·진단 출력에 그대로 쓴다) */
  label: string;
  policy: ReferencePolicy;
  /**
   * 이 문서에 이용자 이름이 비정규화되어 있으면 그 필드명.
   * 부모가 이미 사라진 뒤 "이 ID 가 누구였는지" 를 복원하는 유일한 단서다.
   */
  nameField?: string;
  /** 이 정책을 고른 근거 — 나중에 바꾸려는 사람이 읽어야 한다 */
  why: string;
}

/**
 * 이용자 문서 ID 를 저장하는 모든 위치.
 *
 * 새 컬렉션이 이용자를 참조하기 시작하면 **여기에 먼저 줄을 추가**한다.
 * 가드·진단·정리가 모두 이 배열을 읽으므로, 빠뜨리면 세 곳이 동시에 눈이 먼다.
 */
export const BENEFICIARY_REFERENCES: readonly BeneficiaryReference[] = [
  {
    collection: 'activityRecords',
    field: 'beneficiaryId',
    shape: 'single',
    orgField: 'orgId',
    label: '활동기록',
    policy: 'block',
    nameField: 'beneficiaryName',
    why:
      '바우처 정산·사업 보고의 증빙 원본이다. 부모가 사라져도 기록 자체는 남아야 하므로 ' +
      '하드 삭제를 막고 종결일자(endDate)·비활성으로 유도한다.',
  },
  {
    collection: 'activityPlans',
    field: 'beneficiaryId',
    shape: 'single',
    orgField: 'orgId',
    label: '활동계획(이용자별)',
    policy: 'block',
    why:
      '월간 활동보고서의 계획시간 산출 근거다(useMonthlyCalculations). 지난 달 보고서를 ' +
      '다시 뽑을 수 있어야 하므로 보존한다.',
  },
  {
    collection: 'activityPlans',
    field: 'clientId',
    shape: 'single',
    orgField: 'orgId',
    label: '활동계획(실적 입력 경로)',
    policy: 'block',
    nameField: 'clientName',
    why:
      '같은 컬렉션의 실적 입력 경로가 쓰는 별도 필드다(ADR-0002의 겸용 스키마). ' +
      'beneficiaryId 만 보면 이 문서들을 통째로 놓친다.',
  },
  {
    collection: 'classMatchings',
    field: 'beneficiaryId',
    shape: 'single',
    orgField: 'organizationId',
    label: '반별 매칭',
    policy: 'cascade',
    why:
      '반 배정은 이용자가 있어야 의미가 있는 배정 정보이고 보존 의무가 없다. 이름이 ' +
      '비정규화되어 있지 않아 부모가 사라지면 화면에 문서 ID 가 그대로 노출된다 ' +
      '(useClassMatchingManager 의 이름 폴백). 부모보다 먼저 지운다.',
  },
  {
    collection: 'beneficiaryMonthlyActivities',
    field: 'beneficiaryId',
    shape: 'single',
    orgField: 'orgId',
    label: '당사자 월별 활동정보',
    policy: 'cascade',
    why: '월별 계획틀·특이사항으로 부모 없이는 의미가 없다. 보존 의무도 없다.',
  },
  {
    collection: 'groups',
    field: 'beneficiaryIds',
    shape: 'array',
    orgField: 'orgId',
    label: '반 편성',
    policy: 'unlink',
    why:
      '반 문서는 구성원 목록과 별개로 존재 의미가 있으므로 배열에서 ID 만 뺀다. ' +
      '2026-08-15 기준 src/ 안에 호출부가 없는 병행 경로지만, 과거 데이터가 남아 있을 수 ' +
      '있으므로 목록에서 빼지 않는다 — 안 쓰는 경로일수록 고아가 조용히 쌓인다.',
  },
];

/**
 * 이용자 문서의 서브컬렉션 — 부모와 생사를 같이한다.
 *
 * `deleteBeneficiary` 가 이미 배치로 함께 지우지만, 배치가 중간에 실패하면 부모만 사라지고
 * 남을 수 있다. 진단은 collectionGroup 으로 부모 없는 잔여물을 따로 센다.
 */
export const BENEFICIARY_SUBCOLLECTIONS: readonly string[] = ['hourHistories'];

/**
 * **ID 가 아니라 이름 문자열로만** 이용자와 연결되는 곳.
 *
 * `BENEFICIARY_REFERENCES` 에 넣으면 안 된다 — 넣는 순간 진단이 이름을 문서 ID 로 오인해
 * 전건을 고아로 신고한다. 목록에서 빠진 이유를 남기려고 여기 둔다.
 */
export const NAME_ONLY_REFERENCES: readonly { collection: string; field: string; why: string }[] = [
  {
    collection: 'voucherPayments',
    field: 'beneficiaryName',
    why:
      '바우처 결제승인 엑셀 업로드 원본이라 이용자 문서 ID 자체를 갖지 않는다. 이름 문자열로만 ' +
      '연결되므로 ID 기반 고아 검사가 불가능하고, 삭제 가드도 이 컬렉션은 판정할 수 없다. ' +
      '동명이인·개명이 섞이면 사람이 직접 확인하는 수밖에 없다.',
  },
];

/** 하드 삭제를 막아야 하는 참조들 (보존 대상). */
export function blockingReferences(): BeneficiaryReference[] {
  return BENEFICIARY_REFERENCES.filter(r => r.policy === 'block');
}

/** 부모보다 먼저 지워야 하는 참조들. */
export function cascadeReferences(): BeneficiaryReference[] {
  return BENEFICIARY_REFERENCES.filter(r => r.policy === 'cascade');
}

/** 문서는 두고 참조만 떼어내야 하는 참조들. */
export function unlinkReferences(): BeneficiaryReference[] {
  return BENEFICIARY_REFERENCES.filter(r => r.policy === 'unlink');
}

/**
 * 참조 문서 하나에서 이용자 ID 를 꺼낸다 (단일/배열 형태를 흡수).
 *
 * 오염된 문서(필드 없음, 타입 불일치, 빈 문자열)는 조용히 건너뛴다 — 빈 문자열을 ID 로
 * 취급하면 살아있는 이용자가 없는 모든 문서가 고아로 잡힌다.
 */
export function extractReferencedIds(
  reference: Pick<BeneficiaryReference, 'field' | 'shape'>,
  data: Record<string, unknown> | undefined,
): string[] {
  const raw = data?.[reference.field];

  if (reference.shape === 'array') {
    if (!Array.isArray(raw)) return [];
    return raw.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  }

  return typeof raw === 'string' && raw.trim() !== '' ? [raw] : [];
}

/**
 * 참조 문서에 비정규화되어 있는 이용자 이름을 꺼낸다 (없으면 빈 문자열).
 * 부모가 이미 삭제된 뒤에는 이것이 "그 ID 가 누구였는지" 를 아는 유일한 방법이다.
 */
export function extractDenormalizedName(
  reference: Pick<BeneficiaryReference, 'nameField'>,
  data: Record<string, unknown> | undefined,
): string {
  if (!reference.nameField) return '';
  const raw = data?.[reference.nameField];
  return typeof raw === 'string' ? raw.trim() : '';
}

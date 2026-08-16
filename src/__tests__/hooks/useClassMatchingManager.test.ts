import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

// 외부 의존성 Mock 설정
const mockGetBeneficiaries = vi.fn();
const mockGetOrganizationMembers = vi.fn();
const mockGetOrganization = vi.fn();
const mockGetClassMatchings = vi.fn();
const mockGetDailyPlanTemplates = vi.fn();
const mockGetGroupsForYearMonth = vi.fn();
const mockSaveClassMatchings = vi.fn();
const mockDeleteClassMatching = vi.fn();

vi.mock('../../lib/firestore/beneficiaries', () => ({
    getBeneficiaries: (...args: any[]) => mockGetBeneficiaries(...args),
}));

vi.mock('../../lib/firestore', () => ({
    getOrganizationMembers: (...args: any[]) => mockGetOrganizationMembers(...args),
    getOrganization: (...args: any[]) => mockGetOrganization(...args),
    updateOrganization: vi.fn(),
}));

vi.mock('../../lib/firestore/classMatchings', () => ({
    getClassMatchings: (...args: any[]) => mockGetClassMatchings(...args),
    saveClassMatchings: (...args: any[]) => mockSaveClassMatchings(...args),
    deleteClassMatching: (...args: any[]) => mockDeleteClassMatching(...args),
}));

vi.mock('../../lib/firestore/dailyPlanTemplates', () => ({
    getDailyPlanTemplates: (...args: any[]) => mockGetDailyPlanTemplates(...args),
}));

const mockGetBeneficiaryMonthlyActivitiesByMonth = vi.fn();
vi.mock('../../lib/firestore/beneficiaryMonthlyActivities', () => ({
    getBeneficiaryMonthlyActivitiesByMonth: (...args: any[]) => mockGetBeneficiaryMonthlyActivitiesByMonth(...args),
}));

vi.mock('../../lib/groupHistory', () => ({
    getGroupsForYearMonth: (...args: any[]) => mockGetGroupsForYearMonth(...args),
}));

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        userData: { organizationId: 'org1', name: 'Admin', email: 'admin@test.com' },
    }),
}));

const mockToastError = vi.fn();
const mockToastSuccess = vi.fn();
vi.mock('react-hot-toast', () => ({
    default: {
        error: (...args: any[]) => mockToastError(...args),
        success: (...args: any[]) => mockToastSuccess(...args),
    },
}));

vi.mock('../../lib/logger', () => ({
    logger: {
        error: vi.fn(),
        info: vi.fn(),
    },
}));

// Hook 임포트
import { useClassMatchingManager } from '../../hooks/useClassMatchingManager';

describe('useClassMatchingManager', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        // 기본 Mock 반환값 설정
        mockGetBeneficiaries.mockResolvedValue([
            { id: 'b1', name: '홍길동', isActive: true, registrationDate: '2023-01-01' },
            { id: 'b2', name: '김철수', isActive: true, registrationDate: '2023-01-01' },
        ]);
        mockGetOrganizationMembers.mockResolvedValue([
            { id: 's1', name: '선생님1', role: 'staff' },
            { id: 's2', name: '선생님2', role: 'staff' },
        ]);
        mockGetOrganization.mockResolvedValue({ id: 'org1', name: '테스트 기관' });
        mockGetGroupsForYearMonth.mockReturnValue(['A반', 'B반']);
        mockGetDailyPlanTemplates.mockResolvedValue([]);
        mockGetBeneficiaryMonthlyActivitiesByMonth.mockResolvedValue([]);
    });

    describe('초기 데이터 로딩 및 이전 달 이월 로직', () => {
        it('이번 달 매칭이 없고 이전 달 매칭이 있으면 temp- ID로 이월한다', async () => {
            // 이번 달 데이터 없음
            mockGetClassMatchings.mockImplementation((orgId, yearMonth) => {
                if (yearMonth.endsWith('-05')) return Promise.resolve([]); // 현재 달이 5월이라고 가정 (테스트 환경에 따라 다름)
                return Promise.resolve([]); // 기본적으로 빈 배열
            });

            // 임의의 년월을 강제로 맞추기보다, getClassMatchings 호출 순서를 기반으로 mock
            mockGetClassMatchings
                .mockResolvedValueOnce([]) // 이번 달: 없음
                .mockResolvedValueOnce([ // 이전 달: 이월 대상
                    { id: 'prev1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-04' }
                ]);

            const { result } = renderHook(() => useClassMatchingManager());

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            const matchings = result.current.matchings;
            expect(matchings).toHaveLength(2); // b1, b2

            const b1Matching = matchings.find(m => m.beneficiaryId === 'b1');
            expect(b1Matching?.id).toMatch(/^temp-/); // 새 ID 생성 확인
            expect(b1Matching?.group).toBe('A반'); // 이전 달 데이터 유지 확인

            const b2Matching = matchings.find(m => m.beneficiaryId === 'b2');
            expect(b2Matching?.id).toMatch(/^temp-/); // 빈 템플릿 생성 확인
            expect(b2Matching?.group).toBe(''); // 빈 값
        });

        it('이번 달에 이미 매칭이 있으면 해당 데이터를 사용한다', async () => {
            mockGetClassMatchings
                .mockResolvedValueOnce([
                    { id: 'current1', beneficiaryId: 'b1', group: 'B반', staffId: 's2', staffIds: ['s2'], organizationId: 'org1', yearMonth: '2023-05' }
                ])
                .mockResolvedValueOnce([]); // 이전 달 무시됨

            const { result } = renderHook(() => useClassMatchingManager());

            await waitFor(() => {
                expect(result.current.loading).toBe(false);
            });

            const b1Matching = result.current.matchings.find(m => m.beneficiaryId === 'b1');
            expect(b1Matching?.id).toBe('current1'); // 기존 ID 유지
            expect(b1Matching?.group).toBe('B반');
        });
    });

    describe('isDirty 계산 (데이터 변경 감지)', () => {
        it('초기 로드 직후 (temp- ID 포함)에는 isDirty가 false이다', async () => {
            mockGetClassMatchings.mockResolvedValue([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]);
            
            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            expect(result.current.isDirty).toBe(false);
        });

        it('이용자의 반(group)을 변경하면 isDirty가 true가 된다', async () => {
            mockGetClassMatchings.mockResolvedValue([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]);
            
            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            act(() => {
                result.current.assignToGroup('b1', 'B반');
            });

            expect(result.current.isDirty).toBe(true);
        });

        // 회귀: isDirty 가 matchings 만 비교하던 시절, 반을 새로 추가하기만 하면
        // (이용자를 옮기지 않으므로) matchings 가 그대로라 dirty 가 false 로 남아
        // '미저장' 경고 없이 반 목록 변경이 통째로 유실됐다.
        it('반을 새로 추가하기만 해도 isDirty가 true가 된다', async () => {
            mockGetClassMatchings.mockResolvedValue([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]);

            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));
            expect(result.current.isDirty).toBe(false);

            act(() => {
                result.current.setLocalGroups(['A반', 'B반', 'C반']); // 반 관리 모달에서 C반 추가
            });
            act(() => {
                result.current.handleSaveGroups(); // 모달의 '저장' — 로컬 상태만 반영된다
            });

            expect(result.current.groups).toEqual(['A반', 'B반', 'C반']);
            expect(result.current.isDirty).toBe(true);
        });

        // 반 목록을 원래 값으로 되돌려도 dirty 는 유지된다 — handleSaveGroups 가
        // groupHistory 에 '이 달의 반 목록' 항목을 명시적으로 추가하고, 그 항목 자체가
        // 저장 대상이기 때문이다(이전에는 그 달 항목이 없어 기관 문서 폴백을 탔다).
        it('반 목록을 되돌려도 groupHistory 변경이 남아 isDirty가 유지된다', async () => {
            mockGetClassMatchings.mockResolvedValue([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]);

            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            act(() => { result.current.setLocalGroups(['A반', 'B반', 'C반']); });
            act(() => { result.current.handleSaveGroups(); });
            expect(result.current.isDirty).toBe(true);

            act(() => { result.current.setLocalGroups(['A반', 'B반']); });
            act(() => { result.current.handleSaveGroups(); });
            expect(result.current.groups).toEqual(['A반', 'B반']);
            expect(result.current.isDirty).toBe(true);
        });
    });

    describe('반 배정 로직 (assignToGroup / removeFromGroup)', () => {
        it('반에 배정하면 group과 해당 반의 staffIds가 함께 연동된다', async () => {
            mockGetClassMatchings.mockResolvedValueOnce([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]).mockResolvedValueOnce([]);

            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            act(() => {
                result.current.assignToGroup('b2', 'A반');
            });

            const b2Matching = result.current.matchings.find(m => m.beneficiaryId === 'b2');
            expect(b2Matching?.group).toBe('A반');
            expect(b2Matching?.staffIds).toEqual(['s1']); // A반 담당자가 동기화됨
            expect(b2Matching?.staffId).toBe('s1');
        });

        it('미배정 처리 시 group, staffId, staffIds 모두 초기화된다', async () => {
            mockGetClassMatchings.mockResolvedValueOnce([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]).mockResolvedValueOnce([]);

            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            act(() => {
                result.current.removeFromGroup('b1');
            });

            const b1Matching = result.current.matchings.find(m => m.beneficiaryId === 'b1');
            expect(b1Matching?.group).toBe('');
            expect(b1Matching?.staffIds).toEqual([]);
            expect(b1Matching?.staffId).toBe('');
        });
    });

    describe('반별 담당 인력 교체 (setGroupStaffs)', () => {
        it('반 전체 담당인력 교체 시 동일 반의 모든 이용자의 staffId(s)가 동기화된다', async () => {
            mockGetClassMatchings.mockResolvedValueOnce([
                { id: 'current1', beneficiaryId: 'b1', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' },
                { id: 'current2', beneficiaryId: 'b2', group: 'A반', staffId: 's1', staffIds: ['s1'], organizationId: 'org1', yearMonth: '2023-05' }
            ]).mockResolvedValueOnce([]);

            const { result } = renderHook(() => useClassMatchingManager());
            await waitFor(() => expect(result.current.loading).toBe(false));

            act(() => {
                result.current.setGroupStaffs('A반', ['s1', 's2']);
            });

            const matchings = result.current.matchings;
            expect(matchings.find(m => m.beneficiaryId === 'b1')?.staffIds).toEqual(['s1', 's2']);
            expect(matchings.find(m => m.beneficiaryId === 'b2')?.staffIds).toEqual(['s1', 's2']);
            expect(matchings.find(m => m.beneficiaryId === 'b1')?.staffId).toBe('s1'); // 첫 번째 요소
        });
    });
});

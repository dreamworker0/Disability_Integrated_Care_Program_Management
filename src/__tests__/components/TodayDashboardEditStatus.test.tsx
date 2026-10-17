/**
 * 직원 홈에서 저장하는 활동 일지의 상태값.
 *
 * firestore.rules 는 메뉴 쓰기 권한이 없는 작성자의 결과 상태를 없음/pending_review/absent 로만
 * 허용한다. 예전 화면은 출석 기록을 편집할 때 status 를 빼고 보냈는데, 그러면 관리자가 확인한
 * (completed) 기록은 completed 가 그대로 남아 규칙에 막힌다. 편집도 항상 상태를 보내야 한다.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TodayDashboard from '../../components/employee/TodayDashboard';
import { employeeRecordStatus } from '../../lib/employeeRecordStatus';

const mockAdd = vi.fn();
const mockUpdate = vi.fn();

vi.mock('../../lib/firestore/activityRecords', () => ({
    addActivityRecord: (...args: unknown[]) => mockAdd(...args),
    updateActivityRecord: (...args: unknown[]) => mockUpdate(...args),
    deleteActivityRecord: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
    default: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('react-router-dom');
    return { ...actual, useNavigate: () => vi.fn() };
});

vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'emp-1' },
        userData: { welcomeDismissed: true, organizationId: 'org-1', id: 'emp-1', uid: 'emp-1' },
    }),
}));

vi.mock('../../hooks/useScheduleExclusion', () => ({
    useScheduleExclusion: () => ({
        resolveExclusion: () => ({ excludeWeekends: false, excludeHolidays: false }),
        scheduleSettingsLoading: false,
    }),
}));

let dashboard: Record<string, unknown> = {};
vi.mock('../../hooks/useTodayDashboard', () => ({
    useTodayDashboard: () => dashboard,
}));

const seedDashboard = (recordStatus: string | null) => {
    dashboard = {
        isLoading: false,
        plans: [],
        beneficiaries: { 'ben-1': { id: 'ben-1', name: '김이용', orgId: 'org-1' } },
        myMatchings: [{ id: 'm-1', group: 'A반', beneficiaryId: 'ben-1', staffIds: ['emp-1'] }],
        myGroups: ['A반'],
        todayRecords: [{
            id: 'rec-1',
            beneficiaryId: 'ben-1',
            date: '2026-05-07',
            createdBy: 'emp-1',
            startTime: '09:00',
            endTime: '16:00',
            supportContent: '산책',
            status: recordStatus,
        }],
        holidays: {},
        templates: [],
        employees: {},
        monthlyActivities: [],
        refresh: vi.fn(),
        fetchedDateStr: '2026-05-07',
    };
};

const openEditAndSave = async (saveLabel: string) => {
    render(
        <MemoryRouter>
            <TodayDashboard />
        </MemoryRouter>,
    );
    fireEvent.click(screen.getByText(/오늘 기록 완료됨|결석/));
    fireEvent.click(screen.getByTitle('내 기록 수정'));
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: saveLabel }));
    });
};

describe('employeeRecordStatus', () => {
    it('출석은 항상 확인 대기(pending_review)', () => {
        expect(employeeRecordStatus('present')).toBe('pending_review');
    });

    it('결석은 absent', () => {
        expect(employeeRecordStatus('absent')).toBe('absent');
    });
});

describe('TodayDashboard — 편집 저장 시 상태값', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUpdate.mockResolvedValue(undefined);
        localStorage.clear();
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 4, 7, 10, 0));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('관리자가 확인한(completed) 기록을 고치면 pending_review 로 보낸다', async () => {
        seedDashboard('completed');
        await openEditAndSave('수정 저장');
        expect(mockUpdate).toHaveBeenCalledTimes(1);
        expect(mockUpdate).toHaveBeenCalledWith(
            'rec-1',
            expect.objectContaining({ status: 'pending_review' }),
        );
    });

    it('확인 대기 기록을 고쳐도 상태를 빼지 않고 pending_review 로 보낸다', async () => {
        seedDashboard('pending_review');
        await openEditAndSave('수정 저장');
        expect(mockUpdate).toHaveBeenCalledWith(
            'rec-1',
            expect.objectContaining({ status: 'pending_review' }),
        );
    });

    it('결석 기록을 고치면 absent 로 보낸다', async () => {
        seedDashboard('absent');
        await openEditAndSave('결석 수정 저장');
        expect(mockUpdate).toHaveBeenCalledWith(
            'rec-1',
            expect.objectContaining({ status: 'absent' }),
        );
    });
});

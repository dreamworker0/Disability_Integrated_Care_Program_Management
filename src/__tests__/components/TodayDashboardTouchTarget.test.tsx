import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import GroupTabs from '../../components/employee/TodayDashboard/GroupTabs';
import BeneficiaryList from '../../components/employee/TodayDashboard/BeneficiaryList';

// Lucide-react 아이콘 mock (테스트 렌더링 간소화)
vi.mock('lucide-react', () => ({
  User: () => <div data-testid="icon-user">User</div>,
  CheckCircle: () => <div data-testid="icon-check">CheckCircle</div>,
  XCircle: () => <div data-testid="icon-x">XCircle</div>,
  ChevronUp: () => <div data-testid="icon-up">ChevronUp</div>,
  ChevronDown: () => <div data-testid="icon-down">ChevronDown</div>,
  Plus: () => <div data-testid="icon-plus">Plus</div>,
  Lock: () => <div data-testid="icon-lock">Lock</div>,
  Pencil: () => <div data-testid="icon-pencil">Pencil</div>,
  Trash2: () => <div data-testid="icon-trash">Trash2</div>,
  Clock: () => <div data-testid="icon-clock">Clock</div>,
  Users: () => <div data-testid="icon-users">Users</div>,
}));

describe('TodayDashboard Touch Target Accessibility (R3)', () => {
  describe('GroupTabs Component', () => {
    it('GroupTabs의 모든 버튼은 최소 48px 높이(min-h-[48px])를 가져야 한다', () => {
      const myGroups = ['A', 'B'];
      const onSelectGroup = vi.fn();

      render(
        <GroupTabs
          myGroups={myGroups}
          selectedGroup={null}
          onSelectGroup={onSelectGroup}
        />
      );

      const buttons = screen.getAllByRole('button');
      expect(buttons.length).toBeGreaterThan(0);

      buttons.forEach(btn => {
        const className = btn.className;
        // min-h-[48px]가 클래스 목록에 반드시 포함되어야 함
        expect(className).toContain('min-h-[48px]');
      });
    });
  });

  describe('BeneficiaryList Component', () => {
    const defaultProps = {
      // classMatchings 의 조직 격리 필드는 organizationId 다(orgId 가 아니다).
      // 그룹명은 키(matchingsByGroup 의 'A')로 넘기고, 문서는 group 필드를 쓴다.
      matchingsByGroup: {
        'A': [{
          id: 'm1', organizationId: 'org1', yearMonth: '2026-06',
          group: 'A', beneficiaryId: 'b1', staffId: 'user1', staffIds: ['user1'],
        }]
      },
      beneficiaries: {
        'b1': {
          id: 'b1', orgId: 'org1', name: '홍길동', birthDate: '1990-01-01',
          // gender 는 스키마 기본값이 '남' 인 한글 값이다('M' 이 아니다).
          gender: '남', allottedHours: 132, disabilityType: '발달',
          isActive: true, createdAt: '2026-01-01', updatedAt: '2026-01-01',
          assignedStaffUids: ['user1'],
        }
      },
      todayRecords: [],
      monthlyActivities: [],
      expandedBenId: null,
      setExpandedBenId: vi.fn(),
      currentUserId: 'user1',
      templates: [],
      filteredPlans: [],
      isReadOnly: false,
      handleOpenMatchingModal: vi.fn(),
      handleOpenEditModal: vi.fn(),
      setRecordToDelete: vi.fn(),
      employees: { 'user1': '직원1' },
      isTodayDate: true,
      currentMinutes: 600,
      targetDateStr: '2026-06-12',
    };

    it('이용자 목록 내의 모든 대화형 버튼은 모바일 터치 타겟 최소 규격(48px)을 보장해야 한다', () => {
      render(<BeneficiaryList {...defaultProps} />);

      const buttons = screen.getAllByRole('button');
      // 버튼이 하나도 없으면 아래 검사는 빈 배열을 돌며 무조건 통과한다 — 대상이 있는지부터 확인
      expect(buttons.length).toBeGreaterThan(0);

      const failures: string[] = [];

      buttons.forEach(btn => {
        // 부분 문자열 비교는 'h-6' 이 'h-64' 에, 'w-8' 이 'w-80' 에 걸리는 오탐을 낸다 —
        // 클래스 토큰 단위로, 반응형 접두사(sm: 등)는 떼고 비교한다.
        const tokens = new Set((btn.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).map(t => t.split(':').pop() ?? t));
        const has = (...names: string[]) => names.some(n => tokens.has(n));
        const innerText = btn.textContent || '';

        // 48px 이상임을 보장하는 Tailwind 클래스들
        const has48pxHeight = has('min-h-[48px]', 'h-12', 'h-14', 'h-16', 'py-3.5', 'py-4');
        const has48pxWidth = has('min-w-[48px]', 'w-12', 'w-14', 'w-16');

        // w-10 h-10(40px) 같이 명시적으로 48px 미만인 크기가 지정되어 있는지 체크
        const isExplicitlyUnder48px = has('w-10', 'h-10', 'w-8', 'h-8', 'w-6', 'h-6');

        if (isExplicitlyUnder48px && (!has48pxHeight || !has48pxWidth)) {
          failures.push(`Button "${innerText.trim() || 'icon'}" has class "${btn.getAttribute('class')}" which violates 48px touch target size.`);
        }
      });

      // 위반이 있으면 실패해야 한다. (예전에는 `failures.length >= 0` 이라 위반이 있어도 항상 통과했다.)
      expect(failures).toEqual([]);
    });
  });
});

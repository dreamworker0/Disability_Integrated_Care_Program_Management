/**
 * releaseNotes — 사용자용 업데이트 소식 데이터
 *
 * 서비스 이용자가 이해할 수 있는 변경 사항만 기술합니다.
 * 기술 용어(컴포넌트명, Firestore, Cloud Functions 등)는 사용하지 않습니다.
 */

export interface ReleaseItem {
    type: 'new' | 'improved' | 'fixed';
    text: string;
}

interface ReleaseNote {
    date: string;
    title?: string;
    items: ReleaseItem[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
    {
        date: '2026-05-07',
        title: '대시보드 편의성 및 매칭 시스템 업데이트 🚀',
        items: [
            { type: 'improved', text: '메인 대시보드가 이용자 중심으로 개편되어 한눈에 일정을 파악하기 쉬워졌습니다.' },
            { type: 'new', text: '이제 하나의 반(그룹)에 여러 명의 활동지원사를 배정할 수 있습니다.' },
            { type: 'improved', text: '매칭 관리 화면에서 페이지 이동 없이 이용자 정보를 바로 수정할 수 있는 기능이 추가되었습니다.' },
            { type: 'fixed', text: '달력에서 휴일이나 주말 이동 시 간헐적으로 날짜를 건너뛰지 않던 문제가 해결되었습니다.' }
        ]
    },
    {
        date: '2026-05-06',
        title: '주간 활동 계획 템플릿 기능 및 메뉴 개편 ✨',
        items: [
            { type: 'new', text: '이용자별 주간 활동 계획(Daily Plan) 템플릿 기능이 새롭게 추가되었습니다.' },
            { type: 'improved', text: '자주 하는 질문(FAQ) 내용이 현장 서비스 환경에 맞게 최신화되었습니다.' },
            { type: 'improved', text: '사이드바 메뉴가 반별 매칭 기능을 중심으로 더욱 직관적이고 편리하게 개편되었습니다.' },
            { type: 'fixed', text: '이용자 상세 화면에서 계획 템플릿 정보가 안정적으로 표시되도록 수정되었습니다.' }
        ]
    },
    {
        date: '2026-05-01',
        title: '🎉 장애인 활동지원 기록 관리 서비스 오픈',
        items: [
            { type: 'new', text: '활동지원사와 이용자 간의 매칭 시스템이 탑재되었습니다.' },
            { type: 'new', text: '매칭된 이용자의 주간 일정을 캘린더와 연동하여 편리하게 관리할 수 있습니다.' },
            { type: 'new', text: '일정별 활동 기록(서비스 내용, 제공 시간 등) 작성 및 조회가 가능합니다.' },
            { type: 'new', text: '기관 관리자를 위한 사용자(활동지원사/이용자) 및 기관 정보 관리 기능이 제공됩니다.' }
        ]
    }
];

/**
 * releaseNotes — 사용자용 업데이트 소식 데이터
 *
 * 서비스 이용자가 이해할 수 있는 변경 사항만 기술합니다.
 * 기술 용어(컴포넌트명, Firestore, Cloud Functions 등)는 사용하지 않습니다.
 *
 * 최신 항목을 배열 맨 앞에 추가합니다.
 * 갱신 절차는 .agent/skills/update-service-content/SKILL.md 참고.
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
        date: '2026-07-25',
        title: '🎒 장애청소년 방과후활동 지원 서비스 오픈',
        items: [
            { type: 'new', text: '당사자별 방과후활동 계획을 달력에서 수립하고, 반별 매칭과 담당 직원 지정까지 한 곳에서 관리할 수 있습니다.' },
            { type: 'new', text: '현장에서 모바일로 활동 일지를 바로 작성할 수 있습니다. 활동 시간, 진행 내용, 특이사항을 체계적으로 기록합니다.' },
            { type: 'new', text: '월별 활동계획 및 기록지를 화면에서 검수하고 인쇄하거나 엑셀 파일로 내려받을 수 있습니다. 기관 직인 이미지를 등록하면 출력물에 함께 인쇄됩니다.' },
            { type: 'new', text: '바우처 결제내역을 올리면 활동 기록과 자동으로 대조하여 시간·금액이 어긋나는 날을 찾아줍니다.' },
            { type: 'new', text: '기관별로 데이터가 완전히 분리되며, 담당 직원은 자신이 맡은 당사자의 계획과 기록만 열람·작성할 수 있습니다.' },
        ],
    },
];

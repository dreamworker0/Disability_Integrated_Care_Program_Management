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
        date: '2026-10-17',
        title: '🔒 직원 가입 코드·건의하기 보안 강화',
        items: [
            { type: 'improved', text: '직원 가입 코드를 더 안전한 방식으로 만들고, 다른 기관과 같은 코드가 나오지 않도록 확인합니다. 이미 받은 코드는 그대로 쓸 수 있습니다.' },
            { type: 'improved', text: '새로 발급한 가입 코드에는 헷갈리기 쉬운 글자(영문 O·I, 숫자 0·1)가 들어가지 않습니다.' },
            { type: 'improved', text: '건의하기에 첨부한 사진은 앱에 올린 본인 사진만 답변 작성에 사용합니다.' },
        ],
    },
    {
        date: '2026-10-09',
        title: '🧾 바우처 결제 취소·중복 업로드 처리 개선',
        items: [
            { type: 'fixed', text: '바우처 결제의 승인취소·매입취소 건을 합계에서 빼던 방식을 고쳐, 취소 건은 합계에서 제외만 합니다. 취소 후 다시 결제한 날이 \'결제누락\'으로 잘못 표시되거나 취소 시간이 두 번 차감되지 않습니다.' },
            { type: 'improved', text: '통계 화면, 바우처 업로드 화면의 합계, 활동 기록 대조가 모두 같은 기준으로 결제 시간을 계산합니다.' },
            { type: 'improved', text: '같은 결제 파일이나 기간이 겹치는 파일을 다시 올려도 이미 저장된 결제는 다시 저장하지 않습니다. 일부가 이미 저장되어 있으면 저장 전에 새 결제만 저장할지 묻습니다.' },
        ],
    },
    {
        date: '2026-07-25',
        title: '🤝 장애인 통합돌봄 서비스 오픈',
        items: [
            { type: 'new', text: '당사자별 통합돌봄 계획을 달력에서 수립하고, 반별 매칭과 담당 직원 지정까지 한 곳에서 관리할 수 있습니다.' },
            { type: 'new', text: '현장에서 모바일로 활동 일지를 바로 작성할 수 있습니다. 활동 시간, 진행 내용, 특이사항을 체계적으로 기록합니다.' },
            { type: 'new', text: '월별 활동계획 및 기록지를 화면에서 검수하고 인쇄하거나 엑셀 파일로 내려받을 수 있습니다. 기관 직인 이미지를 등록하면 출력물에 함께 인쇄됩니다.' },
            { type: 'new', text: '바우처 결제내역을 올리면 활동 기록과 자동으로 대조하여 시간·금액이 어긋나는 날을 찾아줍니다.' },
            { type: 'new', text: '기관별로 데이터가 완전히 분리되며, 담당 직원은 자신이 맡은 당사자의 계획과 기록만 열람·작성할 수 있습니다.' },
        ],
    },
];

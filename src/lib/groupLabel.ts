/**
 * 반 이름 표시. 화면 몇 곳이 반 이름 뒤에 '반'을 붙여 보여 주는데, 관리자는 반 이름을 '햇살반'처럼
 * 이미 '반'까지 넣어 만든다(반 관리 입력칸 안내도 '예: 햇살반, 청소년부'). 그래서 '햇살반반'으로 보였다.
 * 이름이 이미 '반'으로 끝나면 그대로, 아니면(예: 'A', '1') 지금처럼 '반'을 붙인다.
 */
export function formatGroupLabel(group: string | null | undefined): string {
    const name = (group ?? '').trim();
    if (!name) return '';
    return name.endsWith('반') ? name : `${name}반`;
}

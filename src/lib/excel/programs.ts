export interface ExcelProgram {
    mainCategory: string;
    midCategory: string;
    subCategory: string;
    isActive: boolean;
}

export async function downloadProgramsExcel(
    records: ExcelProgram[],
    filename = '프로그램_분류표'
) {
    const XLSX = await import('xlsx');

    const rows = records.map((rec) => ({
        '대분류': rec.mainCategory,
        '중분류': rec.midCategory || '',
        '소분류': rec.subCategory,
        '활성여부(Y/N)': rec.isActive ? 'Y' : 'N',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);

    ws['!cols'] = [
        { wch: 18 },  // 대분류
        { wch: 16 },  // 중분류
        { wch: 28 },  // 소분류
        { wch: 14 },  // 활성여부
    ];

    // 안내 시트 추가 (대분류 가능 값 안내)
    const guideRows = [
        { '안내': '※ 대분류(mainCategory) 가능 값은 아래 네 가지입니다.' },
        { '안내': '직접제공_내부' },
        { '안내': '직접제공_외부' },
        { '안내': '협력업체' },
        { '안내': '기타' },
        { '안내': '' },
        { '안내': '※ 활성여부는 Y 또는 N 으로 입력하세요. (미입력 시 Y 처리)' },
        { '안내': '※ 기존 행(소분류 동일)은 업로드 시 자동으로 건너뜁니다.' },
    ];
    const wsGuide = XLSX.utils.json_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 60 }];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '프로그램목록');
    XLSX.utils.book_append_sheet(wb, wsGuide, '작성안내');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

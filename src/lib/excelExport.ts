/**
 * 엑셀 다운로드 유틸리티
 * 운행일지 데이터를 엑셀 파일로 내보냅니다.
 * xlsx 라이브러리는 동적 import로 필요 시에만 로드합니다 (276KB 절약).
 */

/**
 * 운행일지 데이터를 엑셀 파일로 다운로드
 * @param {Array} logs - 운행일지 배열
 * @param {string} filename - 파일명 (확장자 제외)
 */
interface ExcelDriveLog {
    date?: string;
    timestamp?: { toDate?: () => Date };
    driverName?: string;
    vehicleDisplayName?: string;
    vehicleName?: string;
    startTime?: string;
    endTime?: string;
    departureTime?: string;
    arrivalTime?: string;
    destination?: string;
    purpose?: string;
    departureKm?: number;
    arrivalKm?: number;
    startKm?: number;
    endKm?: number;
    passengerCount?: number;
    hipassCardNumber?: string;
    hipassBalanceBefore?: number;
    hipassBalanceAfter?: number;
    notes?: string;
    [key: string]: unknown;
}

export async function downloadDriveLogsExcel(logs: ExcelDriveLog[], filename = '운행일지', { onError, includeHipass = false }: { onError?: (msg: string) => void; includeHipass?: boolean } = {}) {
    if (!logs || logs.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return false;
    }

    // xlsx 라이브러리 동적 로드
    const XLSX = await import('xlsx');

    // 데이터 변환
    const rows = logs.map((log: ExcelDriveLog) => {
        const distance = ((log.arrivalKm || log.endKm || 0) - (log.departureKm || log.startKm || 0));
        const dateStr = log.date || (log.timestamp?.toDate
            ? log.timestamp.toDate().toISOString().slice(0, 10)
            : '-');

        const row: Record<string, string | number> = {
            '날짜': dateStr,
            '출발시각': log.startTime || log.departureTime || '',
            '도착시각': log.endTime || log.arrivalTime || '',
            '운전자': log.driverName || '',
            '차량': log.vehicleDisplayName || log.vehicleName || '',
            '목적지': log.destination || '',
            '사용목적': log.purpose || '',
            '출발Km': log.departureKm ?? log.startKm ?? '',
            '도착Km': log.arrivalKm ?? log.endKm ?? '',
            '주행거리(km)': distance > 0 ? distance : '',
            '탑승인원': log.passengerCount ?? '',
        };

        if (includeHipass) {
            row['하이패스카드'] = log.hipassCardNumber || '';
            row['사용전금액'] = log.hipassBalanceBefore != null ? log.hipassBalanceBefore : '';
            row['사용후금액'] = log.hipassBalanceAfter != null ? log.hipassBalanceAfter : '';
        }

        row['비고'] = log.notes || '';
        return row;
    });

    // 워크시트 생성
    const ws = XLSX.utils.json_to_sheet(rows);

    // 열 너비 설정
    const cols = [
        { wch: 12 },  // 날짜
        { wch: 6 },   // 출발시각
        { wch: 6 },   // 도착시각
        { wch: 10 },  // 운전자
        { wch: 14 },  // 차량
        { wch: 28 },  // 목적지
        { wch: 22 },  // 사용목적
        { wch: 8 },   // 출발Km
        { wch: 8 },   // 도착Km
        { wch: 8 },   // 주행거리
        { wch: 8 },   // 탑승인원
    ];
    if (includeHipass) {
        cols.push({ wch: 20 });  // 하이패스카드
        cols.push({ wch: 12 });  // 사용전금액
        cols.push({ wch: 12 });  // 사용후금액
    }
    cols.push({ wch: 20 });  // 비고
    ws['!cols'] = cols;

    // 워크북 생성 및 다운로드
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '운행일지');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

/**
 * 정비 기록 엑셀 다운로드용 인터페이스
 */
interface ExcelMaintenanceRecord {
    date?: string;
    vehicleName?: string;
    type?: string;
    cost?: number;
    shop?: string;
    km?: number;
    nextDueKm?: number;
    nextDueDate?: string;
    description?: string;
    blockVehicle?: boolean;
    [key: string]: unknown;
}

/**
 * 정비 기록 데이터를 엑셀 파일로 다운로드
 * @param records - 정비 기록 배열
 * @param filename - 파일명 (확장자 제외)
 * @param typeLabels - type 값 → 한글 라벨 매핑 (예: { oil: '엔진오일' })
 */
export async function downloadMaintenanceExcel(
    records: ExcelMaintenanceRecord[],
    filename = '정비기록',
    { onError, typeLabels = {} }: { onError?: (msg: string) => void; typeLabels?: Record<string, string> } = {},
) {
    if (!records || records.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return false;
    }

    const XLSX = await import('xlsx');

    const rows = records.map((rec) => ({
        '날짜': rec.date || '',
        '차량': rec.vehicleName || '',
        '정비유형': typeLabels[rec.type || ''] || rec.type || '',
        '비용(원)': rec.cost ? rec.cost : '',
        '정비소': rec.shop || '',
        '현재km': rec.km ? rec.km : '',
        '다음정비km': rec.nextDueKm ? rec.nextDueKm : '',
        '다음정비일': rec.nextDueDate || '',
        '메모': rec.description || '',
        '차량차단': rec.blockVehicle ? 'O' : '',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);

    ws['!cols'] = [
        { wch: 12 },  // 날짜
        { wch: 14 },  // 차량
        { wch: 12 },  // 정비유형
        { wch: 12 },  // 비용
        { wch: 16 },  // 정비소
        { wch: 10 },  // 현재km
        { wch: 12 },  // 다음정비km
        { wch: 12 },  // 다음정비일
        { wch: 24 },  // 메모
        { wch: 8 },   // 차량차단
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '정비기록');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

/**
 * 주유 기록 엑셀 다운로드용 인터페이스
 */
interface ExcelFuelLog {
    date?: string;
    createdAt?: unknown;
    vehicleName?: string;
    driverName?: string;
    meterReading?: number;
    fuelType?: string;
    fuelAmount?: number;
    fuelCost?: number;
    notes?: string;
    [key: string]: unknown;
}

/**
 * 주유 기록 데이터를 엑셀 파일로 다운로드
 */
export async function downloadFuelLogsExcel(
    records: ExcelFuelLog[],
    filename = '주유기록',
    { onError }: { onError?: (msg: string) => void } = {},
) {
    if (!records || records.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return false;
    }

    const XLSX = await import('xlsx');

    const rows = records.map((rec) => {
        let timeStr = '';
        if (rec.createdAt) {
            const ca = rec.createdAt as { seconds: number; toDate?: () => Date } | undefined;
            const d = ca instanceof Date ? ca : ca?.toDate?.() || null;
            if (d) timeStr = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
        }
        const isChargeable = ['electric', 'hydrogen'].includes(rec.fuelType || '');
        const unit = isChargeable ? (rec.fuelType === 'hydrogen' ? 'kg' : 'kWh') : 'L';
        return {
            '날짜': rec.date || '',
            '시각': timeStr,
            '차량': rec.vehicleName || '',
            '주유/충전원': rec.driverName || '',
            '주유미터(km)': rec.meterReading ? rec.meterReading : '',
            [`주유/충전량`]: rec.fuelAmount ? `${rec.fuelAmount} ${unit}` : '',
            '주유/충전금액(원)': rec.fuelCost ? rec.fuelCost : '',
            '비고': rec.notes || '',
        };
    });

    const ws = XLSX.utils.json_to_sheet(rows);

    ws['!cols'] = [
        { wch: 12 },  // 날짜
        { wch: 8 },   // 시각
        { wch: 14 },  // 차량
        { wch: 10 },  // 주유/충전원
        { wch: 12 },  // 주유미터
        { wch: 12 },  // 주유/충전량
        { wch: 14 },  // 주유/충전금액
        { wch: 24 },  // 비고
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '주유충전기록');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

/**
 * 하이패스 충전 기록 엑셀 다운로드용 인터페이스
 */
interface ExcelHipassCharge {
    date?: string;
    createdAt?: unknown;
    vehicleName?: string;
    chargerName?: string;
    cardNumber?: string;
    chargeAmount?: number;
    balanceBefore?: number;
    balanceAfter?: number;
}

/**
 * 하이패스 충전 기록 데이터를 엑셀 파일로 다운로드
 */
export async function downloadHipassChargesExcel(
    records: ExcelHipassCharge[],
    filename = '하이패스충전기록',
    { onError }: { onError?: (msg: string) => void } = {},
) {
    if (!records || records.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return false;
    }

    const XLSX = await import('xlsx');

    const rows = records.map((rec) => {
        let timeStr = '';
        if (rec.createdAt) {
            const ca = rec.createdAt as { seconds: number; toDate?: () => Date } | undefined;
            const d = ca instanceof Date ? ca : ca?.toDate?.() || null;
            if (d) timeStr = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
        }
        return {
            '날짜': rec.date || '',
            '시각': timeStr,
            '충전자': rec.chargerName || '',
            '차량': rec.vehicleName || '',
            '하이패스 카드': rec.cardNumber || '',
            '충전금액(원)': rec.chargeAmount ? rec.chargeAmount : '',
            '충전전잔액(원)': rec.balanceBefore != null ? rec.balanceBefore : '',
            '충전후잔액(원)': rec.balanceAfter != null ? rec.balanceAfter : '',
        };
    });

    const ws = XLSX.utils.json_to_sheet(rows);

    ws['!cols'] = [
        { wch: 12 },  // 날짜
        { wch: 8 },   // 시각
        { wch: 10 },  // 충전자
        { wch: 14 },  // 차량
        { wch: 20 },  // 하이패스 카드
        { wch: 12 },  // 충전금액
        { wch: 14 },  // 충전전잔액
        { wch: 14 },  // 충전후잔액
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '하이패스충전기록');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

/**
 * 프로그램 분류표 엑셀 다운로드용 인터페이스
 */
interface ExcelProgram {
    mainCategory: string;
    midCategory: string;
    subCategory: string;
    isActive: boolean;
}

/**
 * 프로그램 분류표 데이터를 엑셀 파일로 다운로드
 * 기존 데이터를 포함하여 내보내므로, 행을 추가한 뒤 다시 업로드하는 용도로 사용.
 */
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

/**
 * 기관 전체 활동계획 엑셀 양식 다운로드 (exceljs 사용, 드롭다운/유효성검사 지원)
 */
export async function downloadActivityPlanTemplateExcel(
    filename = '활동계획_업로드양식',
    { 
        onError, 
        groups = [], 
        programs = [],
        startDate,
        endDate,
        excludeWeekends = false,
        excludeHolidays = false,
        holidays = {},
        timeSlots = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'],
        existingPlans = []
    }: { 
        onError?: (msg: string) => void; 
        groups?: string[]; 
        programs?: string[];
        startDate?: Date;
        endDate?: Date;
        excludeWeekends?: boolean;
        excludeHolidays?: boolean;
        holidays?: Record<string, string>;
        timeSlots?: string[];
        existingPlans?: { date: string; group: string; timeSlot: string; program?: string; [key: string]: unknown }[];
    } = {},
) {
    try {
        const ExcelJS = (await import('exceljs')).default;
        const { saveAs } = await import('file-saver');

        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('활동계획');

        // 헤더 추가
        ws.addRow(['날짜', '배정반', '오전/오후', '프로그램']);

        // 예시 또는 자동 데이터 추가
        const dayNames = ['일', '월', '화', '수', '목', '금', '토'];

        if (startDate && endDate) {
            const end = new Date(endDate);
            
            // 반을 먼저 순회하도록 변경
            for (const group of groups) {
                const currentDate = new Date(startDate);
                
                while (currentDate <= end) {
                    const day = currentDate.getDay(); // 0: 일, 6: 토
                    const isWeekend = day === 0 || day === 6;
                    
                    // Date를 로컬 타임존 기준으로 yyyy-MM-dd 문자열로 변환 (getTimezoneOffset 보정)
                    const offset = currentDate.getTimezoneOffset() * 60000;
                    const dateYMD = new Date(currentDate.getTime() - offset).toISOString().split('T')[0];
                    const isHoliday = !!holidays[dateYMD];

                    const skipWeekend = excludeWeekends && isWeekend;
                    const skipHoliday = excludeHolidays && isHoliday;
                    
                    if (!skipWeekend && !skipHoliday) {
                        const dateString = `${dateYMD} (${dayNames[day]})`;
                        
                        // 시간대 순회
                        for (const slot of timeSlots) {
                            // 기존 일정 찾기
                            const existingPlan = existingPlans.find(
                                (p) => p.date === dateYMD && p.group === group && p.timeSlot === slot
                            );
                            const programName = existingPlan ? existingPlan.program || '' : '';
                            ws.addRow([dateString, group, slot, programName]);
                        }
                    }
                    currentDate.setDate(currentDate.getDate() + 1);
                }
            }
        } else {
            // 기간 설정이 없을 경우 기본 예시 추가
            const defaultGroup = groups.length > 0 ? groups[0] : 'A';
            const defaultProg1 = programs.length > 0 ? programs[0] : '미술교실';
            const defaultProg2 = programs.length > 1 ? programs[1] : (programs.length > 0 ? programs[0] : '야외산책');
            
            ws.addRow(['2026-05-01 (금)', defaultGroup, '오전', defaultProg1]);
            ws.addRow(['2026-05-01 (금)', defaultGroup, '오후1', defaultProg2]);
        }

        // 열 너비 설정
        ws.columns = [
            { width: 16 }, // 날짜
            { width: 16 }, // 배정반
            { width: 14 }, // 오전/오후
            { width: 30 }, // 프로그램
        ];

        // Data Validation을 위한 숨긴 데이터 시트 생성
        const wsData = wb.addWorksheet('Data');
        wsData.state = 'hidden';

        // 시간대 목록 (이미 위에서 선언했으나 wsData에 입력하기 위해 재사용)
        timeSlots.forEach((slot, i) => {
            wsData.getCell(`A${i + 1}`).value = slot;
        });

        // 반 목록
        groups.forEach((group, i) => {
            wsData.getCell(`B${i + 1}`).value = group;
        });

        // 프로그램 목록
        programs.forEach((prog, i) => {
            wsData.getCell(`C${i + 1}`).value = prog;
        });

        // 활동계획 시트에 데이터 유효성 검사 적용 (A열 날짜 포맷팅 제거)
        for (let i = 2; i <= 1000; i++) {
            // 배정반 (B열)
            if (groups.length > 0) {
                ws.getCell(`B${i}`).dataValidation = {
                    type: 'list',
                    allowBlank: true,
                    formulae: [`Data!$B$1:$B$${groups.length}`]
                };
            }

            // 오전/오후 (C열)
            ws.getCell(`C${i}`).dataValidation = {
                type: 'list',
                allowBlank: true,
                formulae: [`Data!$A$1:$A$${timeSlots.length}`]
            };

            // 프로그램 (D열)
            if (programs.length > 0) {
                ws.getCell(`D${i}`).dataValidation = {
                    type: 'list',
                    allowBlank: true,
                    formulae: [`Data!$C$1:$C$${programs.length}`]
                };
            }
        }

        // 안내 시트 추가
        const wsGuide = wb.addWorksheet('작성안내');
        wsGuide.addRow(['※ 활동계획을 일괄 등록하기 위한 양식입니다.']);
        wsGuide.addRow(['※ 날짜는 2026-05-01 처럼 입력하면 요일은 자동으로 표시됩니다.']);
        wsGuide.addRow(['※ 배정반, 오전/오후, 프로그램은 드롭다운 목록에서 선택하세요. (드롭다운에 없는 내용은 오류가 발생할 수 있습니다.)']);
        wsGuide.addRow(['※ 이미 행이 만들어진 경우, 프로그램명만 선택하여 업로드하면 됩니다.']);
        wsGuide.addRow(['※ 업로드 시, 같은 날짜/같은 반/같은 시간대의 기존 일정은 덮어쓰게 됩니다.']);
        wsGuide.getColumn(1).width = 90;

        // 파일 다운로드
        const buffer = await wb.xlsx.writeBuffer();
        saveAs(new Blob([buffer]), `${filename}.xlsx`);
    } catch (err) {
        console.error('엑셀 생성 오류:', err);
        if (onError) onError('엑셀 양식 생성 중 오류가 발생했습니다.');
    }
}

/**
 * 월별 활동 기록지 엑셀 다운로드용 인터페이스
 */
export interface ExcelMonthlyActivityRecordRow {
    date: Date;
    dayStr: string;
    dayOfWeek: string;
    provider: string;
    planText: string;
    recordText: string;
    noteText: string;
    dailyInternal: number;
    dailyExternal: number;
    dailyCoop: number;
    dailyTrans: number;
}

export interface ExcelMonthlyActivityRecordData {
    month: string; // 'yyyy-MM'
    clientName: string;
    providerName: string;
    allottedHours: number;
    totalInternalTime: number;
    totalExternalTime: number;
    totalCoopTime: number;
    totalTransTime: number;
    totalPlannedTime: number;
    totalActivityTime: number;
    rows: ExcelMonthlyActivityRecordRow[];
}

/**
 * 월별 활동 기록지 데이터를 엑셀 파일로 다운로드
 */
export async function downloadMonthlyActivityRecordExcel(
    data: ExcelMonthlyActivityRecordData,
    filename = '월별활동기록지',
    { onError }: { onError?: (msg: string) => void } = {},
) {
    if (!data.rows || data.rows.length === 0) {
        onError?.('다운로드할 데이터가 없습니다.');
        return false;
    }

    const XLSX = await import('xlsx');

    // 1. 헤더 요약 정보
    const summaryRows = [
        ['월별 활동계획 및 기록지'],
        ['수급자', data.clientName, '제공인력', data.providerName, '해당월', data.month],
        ['총계획시간(시간)', data.totalPlannedTime, '총활동시간(시간)', data.totalActivityTime],
        ['내부시간(시간)', data.totalInternalTime, '외부시간(시간)', data.totalExternalTime, '협력시간(시간)', data.totalCoopTime, '송영시간(시간)', data.totalTransTime],
        []
    ];

    // 2. 데이터 행
    const dataHeaders = ['날짜', '요일', '서비스제공자', '활동계획', '활동기록', '특이사항', '내부(h)', '외부(h)', '협력(h)', '송영(h)'];
    const rowData = data.rows.map(r => [
        r.dayStr,
        r.dayOfWeek,
        r.provider,
        r.planText.replace(/\n/g, ' / '),
        r.recordText.replace(/\n/g, ' / '),
        r.noteText.replace(/\n/g, ' / '),
        r.dailyInternal,
        r.dailyExternal,
        r.dailyCoop,
        r.dailyTrans
    ]);

    const ws = XLSX.utils.aoa_to_sheet([...summaryRows, dataHeaders, ...rowData]);

    // 열 너비 설정
    ws['!cols'] = [
        { wch: 8 },   // 날짜
        { wch: 6 },   // 요일
        { wch: 12 },  // 서비스제공자
        { wch: 40 },  // 활동계획
        { wch: 40 },  // 활동기록
        { wch: 25 },  // 특이사항
        { wch: 8 },   // 내부
        { wch: 8 },   // 외부
        { wch: 8 },   // 협력
        { wch: 8 },   // 송영
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '월별활동기록지');
    XLSX.writeFile(wb, `${filename}.xlsx`);
}

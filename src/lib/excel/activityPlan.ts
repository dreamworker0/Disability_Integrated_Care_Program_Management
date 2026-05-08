import { toast } from 'react-hot-toast';
import { logger } from '../logger';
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

        const dayNames = ['일', '월', '화', '수', '목', '금', '토'];

        if (startDate && endDate) {
            const end = new Date(endDate);
            
            for (const group of groups) {
                const currentDate = new Date(startDate);
                
                while (currentDate <= end) {
                    const day = currentDate.getDay(); // 0: 일, 6: 토
                    const isWeekend = day === 0 || day === 6;
                    
                    const offset = currentDate.getTimezoneOffset() * 60000;
                    const dateYMD = new Date(currentDate.getTime() - offset).toISOString().split('T')[0];
                    const isHoliday = !!holidays[dateYMD];

                    const skipWeekend = excludeWeekends && isWeekend;
                    const skipHoliday = excludeHolidays && isHoliday;
                    
                    if (!skipWeekend && !skipHoliday) {
                        const dateString = `${dateYMD} (${dayNames[day]})`;
                        
                        for (const slot of timeSlots) {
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
            const defaultGroup = groups.length > 0 ? groups[0] : 'A';
            const defaultProg1 = programs.length > 0 ? programs[0] : '미술교실';
            const defaultProg2 = programs.length > 1 ? programs[1] : (programs.length > 0 ? programs[0] : '야외산책');
            
            ws.addRow(['2026-05-01 (금)', defaultGroup, '오전', defaultProg1]);
            ws.addRow(['2026-05-01 (금)', defaultGroup, '오후1', defaultProg2]);
        }

        ws.columns = [
            { width: 16 }, // 날짜
            { width: 16 }, // 배정반
            { width: 14 }, // 오전/오후
            { width: 30 }, // 프로그램
        ];

        const wsData = wb.addWorksheet('Data');
        wsData.state = 'hidden';

        timeSlots.forEach((slot, i) => {
            wsData.getCell(`A${i + 1}`).value = slot;
        });

        groups.forEach((group, i) => {
            wsData.getCell(`B${i + 1}`).value = group;
        });

        programs.forEach((prog, i) => {
            wsData.getCell(`C${i + 1}`).value = prog;
        });

        for (let i = 2; i <= 1000; i++) {
            if (groups.length > 0) {
                ws.getCell(`B${i}`).dataValidation = {
                    type: 'list',
                    allowBlank: true,
                    formulae: [`Data!$B$1:$B$${groups.length}`]
                };
            }

            ws.getCell(`C${i}`).dataValidation = {
                type: 'list',
                allowBlank: true,
                formulae: [`Data!$A$1:$A$${timeSlots.length}`]
            };

            if (programs.length > 0) {
                ws.getCell(`D${i}`).dataValidation = {
                    type: 'list',
                    allowBlank: true,
                    formulae: [`Data!$C$1:$C$${programs.length}`]
                };
            }
        }

        const wsGuide = wb.addWorksheet('작성안내');
        wsGuide.addRow(['※ 활동계획을 일괄 등록하기 위한 양식입니다.']);
        wsGuide.addRow(['※ 날짜는 2026-05-01 처럼 입력하면 요일은 자동으로 표시됩니다.']);
        wsGuide.addRow(['※ 배정반, 오전/오후, 프로그램은 드롭다운 목록에서 선택하세요. (드롭다운에 없는 내용은 오류가 발생할 수 있습니다.)']);
        wsGuide.addRow(['※ 이미 행이 만들어진 경우, 프로그램명만 선택하여 업로드하면 됩니다.']);
        wsGuide.addRow(['※ 업로드 시, 같은 날짜/같은 반/같은 시간대의 기존 일정은 덮어쓰게 됩니다.']);
        wsGuide.getColumn(1).width = 90;

        const buffer = await wb.xlsx.writeBuffer();
        saveAs(new Blob([buffer]), `${filename}.xlsx`);
    } catch (err) {
        { logger.error('엑셀 생성 오류:', err); toast.error('엑셀 생성 오류:'); };
        if (onError) onError('엑셀 양식 생성 중 오류가 발생했습니다.');
    }
}

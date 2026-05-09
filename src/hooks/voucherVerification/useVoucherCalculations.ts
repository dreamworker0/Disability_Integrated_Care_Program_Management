import { useMemo } from 'react';
import { format, isWeekend, eachDayOfInterval, startOfMonth, endOfMonth, parseISO } from 'date-fns';
import { calculateDurationHours } from './utils';
import type { VerificationRow } from './types';

export function useVoucherCalculations(yearMonth: string, data: any): VerificationRow[] {
    return useMemo(() => {
        if (!data) return [];
        const { vouchers, plans, records, beneficiaries, classMatchings, employees, holidays, orgData } = data;

        const template = (orgData as { dailyPlanTemplate?: Array<{ name: string, startTime: string, endTime: string }> })?.dailyPlanTemplate || [
            { name: '오전송영', startTime: '09:00', endTime: '09:30' },
            { name: '오전', startTime: '09:30', endTime: '12:00' },
            { name: '점심', startTime: '12:00', endTime: '13:00' },
            { name: '오후1', startTime: '13:00', endTime: '15:00' },
            { name: '오후2', startTime: '15:00', endTime: '17:30' },
            { name: '오후송영', startTime: '17:30', endTime: '18:00' }
        ];

        const activeClients = beneficiaries.filter((b: any) => b.isActive);
        const map = new Map<string, VerificationRow>();

        vouchers.forEach((v: any) => {
            let startDateStr = '';
            if (v.startTime) {
                const stStr = String(v.startTime).trim();
                const numVal = Number(stStr);
                if (!isNaN(numVal) && numVal > 20000) {
                    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
                    const dt = new Date(excelEpoch.getTime() + numVal * 86400000);
                    startDateStr = dt.toISOString().split('T')[0];
                } else {
                    startDateStr = stStr.substring(0, 10).replace(/[\\/.]/g, '-');
                }
            }
            const isDate = /^\d{4}-\d{2}-\d{2}/.test(startDateStr);
            const dateKey = isDate ? startDateStr : (v.approvedAt ? v.approvedAt.substring(0, 10).replace(/[\\/.]/g, '-') : '');
            
            const bName = v.beneficiaryName.trim();
            const key = `${dateKey}_${bName}`;
            
            if (!map.has(key)) {
                map.set(key, {
                    date: dateKey,
                    beneficiaryName: bName,
                    voucherHours: 0,
                    activityHours: 0,
                    status: 'MISSING_RECORD'
                });
            }
            const row = map.get(key)!;
            
            const baseHours = Math.abs(v.usedHours || 0);
            let hours = 0;
            if (v.paymentType === '정상결제' || v.paymentType === '소급결제') {
                hours += baseHours;
            } else if (v.paymentType === '승인취소' || v.paymentType === '매입취소') {
                hours -= baseHours;
            }
            if (v.serviceType === '인정결제') {
                hours -= baseHours;
            }

            row.voucherHours += hours;
        });

        const currentMonthDate = parseISO(`${yearMonth}-01`);
        const daysInMonth = eachDayOfInterval({
            start: startOfMonth(currentMonthDate),
            end: endOfMonth(currentMonthDate)
        });

        activeClients.forEach((client: any) => {
            const clientId = client.id;
            const bName = client.name.trim();
            const matching = classMatchings.find((m: any) => m.beneficiaryId === clientId);
            
            let defaultEmpName = '';
            if (matching?.staffId) {
                const emp = employees.find((e: any) => e.id === matching.staffId);
                if (emp) defaultEmpName = emp.name;
            }

            daysInMonth.forEach(day => {
                const dateStr = format(day, 'yyyy-MM-dd');
                const key = `${dateStr}_${bName}`;
                const dayPlans = plans.filter((p: any) => p.date === dateStr);
                const dayRecords = records.filter((r: any) => r.date === dateStr);
                const holidayName = holidays[dateStr];
                const hasRealRecord = dayRecords.some((r: any) => r.beneficiaryId === clientId && r.status === 'completed') || 
                                      dayPlans.some((p: any) => p.clientId === clientId && (p.status === 'completed' || p.note));

                if ((isWeekend(day) || holidayName) && !hasRealRecord) {
                    return;
                }

                let dailyTotal = 0;
                let employeeName = '';
                const dailyNoteRecord = dayRecords.find((r: any) => r.timeSlot === '기타' && r.beneficiaryId === clientId);
                if (dailyNoteRecord?.substituteStaffName) {
                    employeeName = dailyNoteRecord.substituteStaffName;
                }

                template.forEach((slotInfo: { name: string, startTime: string, endTime: string }) => {
                    const slot = slotInfo.name;
                    const record = dayRecords.find((r: any) => r.timeSlot === slot && r.beneficiaryId === clientId);
                    const planRecord = dayPlans.find((p: any) => p.timeSlot === slot && p.clientId === clientId);
                    const groupPlan = dayPlans.find((p: any) => p.timeSlot === slot && p.group === matching?.group && !p.clientId);

                    if (!record && !groupPlan && !planRecord) return;
                    if (record?.status === 'hidden') return;

                    const planStartTime = groupPlan?.startTime || planRecord?.startTime || slotInfo.startTime;
                    const planEndTime = groupPlan?.endTime || planRecord?.endTime || slotInfo.endTime;
                    
                    const recStartTime = record?.startTime || planStartTime;
                    const recEndTime = record?.endTime || planEndTime;
                    
                    dailyTotal += calculateDurationHours(recStartTime, recEndTime);
                });

                if (dailyTotal > 0) {
                    if (!map.has(key)) {
                        map.set(key, {
                            date: dateStr,
                            beneficiaryName: bName,
                            voucherHours: 0,
                            activityHours: 0,
                            status: 'MISSING_VOUCHER',
                            employeeName: employeeName || defaultEmpName,
                        });
                    }
                    const row = map.get(key)!;
                    row.activityHours += dailyTotal;
                    if (!row.employeeName) {
                        row.employeeName = employeeName || defaultEmpName;
                    }
                }
            });
        });

        const resultList = Array.from(map.values()).map(r => {
            const diff = Math.abs(r.voucherHours - r.activityHours);
            
            if (r.voucherHours > 0 && r.activityHours === 0) {
                r.status = 'MISSING_RECORD';
            } else if (r.voucherHours === 0 && r.activityHours > 0) {
                r.status = 'MISSING_VOUCHER';
            } else if (diff < 0.1) {
                r.status = 'MATCH';
            } else {
                r.status = 'MISMATCH';
            }
            return r;
        });

        resultList.sort((a, b) => b.date.localeCompare(a.date) || a.beneficiaryName.localeCompare(b.beneficiaryName));

        return resultList;
    }, [yearMonth, data]);
}

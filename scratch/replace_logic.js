const fs = require('fs');
const path = 'd:/app/Disability_Weekly_Activity_Record_Management/src/components/admin/MonthlyActivityReport.tsx';
let content = fs.readFileSync(path, 'utf8');

const startIndex = content.indexOf('  const discrepancies = useMemo(() => {');
const endIndexStr = '  const programTime = totalInternalTime + totalExternalTime + totalCoopTime;';
const endIndex = content.indexOf(endIndexStr) + endIndexStr.length;

if (startIndex === -1 || endIndex === -1) {
  console.log('Failed to find start or end index.');
  process.exit(1);
}

const replacement = `  // [인덱싱 기반 최적화]
  const plansByDate = useMemo(() => {
    const map = new Map<string, ActivityPlan[]>();
    plans.forEach(p => {
      if (!map.has(p.date)) map.set(p.date, []);
      map.get(p.date)!.push(p);
    });
    return map;
  }, [plans]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, ActivityRecord[]>();
    records.forEach(r => {
      if (!map.has(r.date)) map.set(r.date, []);
      map.get(r.date)!.push(r);
    });
    return map;
  }, [records]);

  const clientMapByName = useMemo(() => {
    const map = new Map<string, Beneficiary>();
    activeClients.forEach(c => map.set(c.name.trim(), c));
    return map;
  }, [activeClients]);

  const activeTemplate = useMemo(() => {
    return organization?.dailyPlanTemplate && organization.dailyPlanTemplate.length > 0 
      ? organization.dailyPlanTemplate 
      : DEFAULT_TEMPLATE;
  }, [organization]);

  const matchingsByClient = useMemo(() => {
    const map = new Map<string, string>();
    classMatchings.forEach(m => {
      if (m.group) map.set(m.beneficiaryId, m.group);
    });
    return map;
  }, [classMatchings]);

  const discrepancies = useMemo(() => {
    const stats: Record<string, { 
      match: number; 
      mismatch: number; 
      missingRecord: number; 
      missingVoucher: number; 
      firstMismatchDate?: string; 
      firstMissingRecordDate?: string; 
      firstMissingVoucherDate?: string; 
      issueDates: string[]; 
      mismatchDates: string[];
      missingRecordDates: string[];
      missingVoucherDates: string[];
    }> = {};
    activeClients.forEach(c => {
      stats[c.id] = { match: 0, mismatch: 0, missingRecord: 0, missingVoucher: 0, issueDates: [], mismatchDates: [], missingRecordDates: [], missingVoucherDates: [] };
    });

    const map = new Map<string, { voucherHours: number, activityHours: number, clientId: string }>();

    vouchers.forEach(v => {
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
      const isDate = /^\\d{4}-\\d{2}-\\d{2}/.test(startDateStr);
      const dateKey = isDate ? startDateStr : (v.approvedAt ? v.approvedAt.substring(0, 10).replace(/[\\/.]/g, '-') : '');
      const bName = (v.beneficiaryName || '').trim();
      
      const client = clientMapByName.get(bName);
      if (!client) return;

      const key = \`\${dateKey}_\${client.id}\`;
      if (!map.has(key)) {
        map.set(key, { voucherHours: 0, activityHours: 0, clientId: client.id });
      }
      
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
      map.get(key)!.voucherHours += hours;
    });

    activeClients.forEach(client => {
      const clientId = client.id;
      const groupName = matchingsByClient.get(clientId);

      daysInMonth.forEach(day => {
        const dateStr = format(day, 'yyyy-MM-dd');
        const key = \`\${dateStr}_\${clientId}\`;
        const dayPlans = plansByDate.get(dateStr) || [];
        const dayRecords = recordsByDate.get(dateStr) || [];
        const holidayName = holidays[dateStr];

        const hasRealRecord = dayRecords.some(r => r.beneficiaryId === clientId && r.status === 'completed') || 
                              dayPlans.some(p => p.clientId === clientId && (p.status === 'completed' || p.note));

        if ((isWeekend(day) || holidayName) && !hasRealRecord) return;

        let dailyTotal = 0;
        activeTemplate.forEach((slotInfo: { name: string, startTime: string, endTime: string }) => {
          const slot = slotInfo.name;
          const record = dayRecords.find(r => r.timeSlot === slot && r.beneficiaryId === clientId);
          const planRecord = dayPlans.find(p => p.timeSlot === slot && p.clientId === clientId);
          const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === groupName && !p.clientId);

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
            map.set(key, { voucherHours: 0, activityHours: 0, clientId });
          }
          map.get(key)!.activityHours += dailyTotal;
        }
      });
    });

    Array.from(map.entries()).forEach(([key, r]) => {
      const dateStr = key.split('_')[0];
      const diff = Math.abs(r.voucherHours - r.activityHours);
      if (r.voucherHours > 0 && r.activityHours === 0) {
        stats[r.clientId].missingRecord++;
        if (!stats[r.clientId].firstMissingRecordDate) stats[r.clientId].firstMissingRecordDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].missingRecordDates.includes(dateStr)) stats[r.clientId].missingRecordDates.push(dateStr);
      } else if (r.voucherHours === 0 && r.activityHours > 0) {
        stats[r.clientId].missingVoucher++;
        if (!stats[r.clientId].firstMissingVoucherDate) stats[r.clientId].firstMissingVoucherDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].missingVoucherDates.includes(dateStr)) stats[r.clientId].missingVoucherDates.push(dateStr);
      } else if (diff < 0.1) {
        stats[r.clientId].match++;
      } else {
        stats[r.clientId].mismatch++;
        if (!stats[r.clientId].firstMismatchDate) stats[r.clientId].firstMismatchDate = dateStr;
        if (!stats[r.clientId].issueDates.includes(dateStr)) stats[r.clientId].issueDates.push(dateStr);
        if (!stats[r.clientId].mismatchDates.includes(dateStr)) stats[r.clientId].mismatchDates.push(dateStr);
      }
    });

    Object.values(stats).forEach(stat => {
      stat.issueDates.sort();
      stat.mismatchDates.sort();
      stat.missingRecordDates.sort();
      stat.missingVoucherDates.sort();
    });

    return stats;
  }, [vouchers, activeClients, plansByDate, recordsByDate, daysInMonth, holidays, matchingsByClient, clientMapByName, activeTemplate]);

  const getSlotCategory = (programName: string) => {
    if (!programName) return '내부';
    const cleanName = programName.trim();
    if (cleanName.includes('송영')) return '송영';
    if (cleanName.includes('(협)')) return '협력';
    if (cleanName.includes('(외부)') || cleanName.includes('(외)')) return '외부';
    if (cleanName.includes('(내부)') || cleanName.includes('(내)')) return '내부';
    
    const matchedProgram = programs.find(p => p.subCategory.trim() === cleanName);
    if (matchedProgram) {
      if (matchedProgram.mainCategory === '직접제공_외부') return '외부';
      if (matchedProgram.mainCategory === '기타') return '내부';
      return '내부';
    }
    return '내부';
  };

  const getDaysString = (dates: string[]) => {
    if (dates.length === 0) return '';
    return \`(\${dates.map(d => parseInt(d.split('-')[2], 10)).join(', ')}일)\`;
  };

  const { rows, totalPlannedTime, totalInternalTime, totalExternalTime, totalCoopTime, totalTransTime, totalActivityTime, programTime } = useMemo(() => {
    let tPlanned = 0;
    let tInternal = 0;
    let tExternal = 0;
    let tCoop = 0;
    let tTrans = 0;

    const filteredDays = daysInMonth.filter(day => !isWeekend(day) || true);

    const generatedRows = filteredDays.map(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const dayPlans = plansByDate.get(dateStr) || [];
      const dayRecords = recordsByDate.get(dateStr) || [];
      
      const holidayName = holidays[dateStr];
      const hasRealRecord = dayRecords.some(r => r.beneficiaryId === selectedClient && r.status === 'completed') || 
                            dayPlans.some(p => p.clientId === selectedClient && (p.status === 'completed' || p.note));

      if (holidayName && !hasRealRecord) {
        return {
          date: day,
          dayStr: format(day, 'd'),
          dayOfWeek: format(day, 'EEE', { locale: ko }),
          provider: assignedStaff?.name || '',
          planText: '',
          recordText: '',
          noteText: \`(결)\${holidayName}\`,
          dailyInternal: 0,
          dailyExternal: 0,
          dailyCoop: 0,
          dailyTrans: 0
        };
      }
      
      const sortedSlots = activeTemplate.map(slotInfo => {
        const slot = slotInfo.name;
        const record = dayRecords.find(r => r.timeSlot === slot && r.beneficiaryId === selectedClient);
        const planRecord = dayPlans.find(p => p.timeSlot === slot && p.clientId === selectedClient);
        const groupPlan = dayPlans.find(p => p.timeSlot === slot && p.group === matching?.group && !p.clientId);
        return { slot, slotInfo, record, planRecord, groupPlan };
      }).filter(s => s.record || s.planRecord || s.groupPlan || s.slot.includes('송영') || s.slot.includes('점심'));

      const hiddenSlots = dayRecords.filter(r => r.beneficiaryId === selectedClient && r.status === 'hidden');
      const times = hiddenSlots.map(record => {
        const plan = dayPlans.find(p => p.timeSlot === record.timeSlot && p.clientId === selectedClient);
        const slotInfo = activeTemplate.find(t => t.name === record.timeSlot);
        const defaultTime = slotInfo ? { start: slotInfo.startTime, end: slotInfo.endTime } : { start: '09:00', end: '10:00' };
        const startTime = (record.startTime?.includes(':') ? record.startTime : (plan?.startTime?.includes(':') ? plan.startTime : defaultTime.start)) || defaultTime.start;
        const endTime = (record.endTime?.includes(':') ? record.endTime : (plan?.endTime?.includes(':') ? plan.endTime : defaultTime.end)) || defaultTime.end;
        return { start: startTime, end: endTime };
      });
      
      times.sort((a, b) => a.start.localeCompare(b.start));
      const mergedTimes: {start: string, end: string}[] = [];
      times.forEach(t => {
        if (mergedTimes.length === 0) {
          mergedTimes.push(t);
        } else {
          const last = mergedTimes[mergedTimes.length - 1];
          if (t.start <= last.end) {
            if (t.end > last.end) last.end = t.end;
          } else {
            mergedTimes.push(t);
          }
        }
      });
      const hiddenSlotTimesStr = mergedTimes.map(t => \`\${t.start}~\${t.end}\`).join(', ');

      const dailyNoteRecord = dayRecords.find(r => r.timeSlot === '기타' && r.beneficiaryId === selectedClient);
      let noteText = dailyNoteRecord?.activityNote || '';
      
      if (!noteText && mergedTimes.length > 0) {
        noteText = \`\${hiddenSlotTimesStr} 미이용\`;
      }

      if (dailyNoteRecord?.specialNote) {
        noteText = \`[\${dailyNoteRecord.specialNote}] \${noteText}\`.trim();
      }
      const hasNote = !!(dailyNoteRecord?.activityNote || noteText);

      const planTexts: string[] = [];
      let recordTexts: string[] = [];
      
      let dailyInternal = 0;
      let dailyExternal = 0;
      let dailyCoop = 0;
      let dailyTrans = 0;
      let dailyPlannedTime = 0;

      let planInternal = 0;
      let planExternal = 0;
      let planCoop = 0;
      let planTrans = 0;

      sortedSlots.forEach(({ slot, slotInfo, record, planRecord, groupPlan }) => {
        const planStartTime = groupPlan?.startTime || planRecord?.startTime || slotInfo.startTime;
        const planEndTime = groupPlan?.endTime || planRecord?.endTime || slotInfo.endTime;
        let planProgram = groupPlan?.program || groupPlan?.planTitle || planRecord?.planTitle || '';
        
        if (!planProgram && slot.includes('송영')) {
          planProgram = '송영서비스';
        } else if (!planProgram && slot.includes('점심')) {
          planProgram = '점심식사';
        }
        
        const planTimeStr = (planStartTime && planEndTime) ? \`\${planStartTime}~\${planEndTime}\` : '';
        const planHours = calculateDurationHours(planStartTime, planEndTime);
        
        if (planTimeStr && planProgram) {
          planTexts.push(\`\${planTimeStr} \${planProgram}\`);
          dailyPlannedTime += planHours;
          
          const cat = getSlotCategory(planProgram);
          if (cat === '송영') planTrans += planHours;
          else if (cat === '외부') planExternal += planHours;
          else if (cat === '협력') planCoop += planHours;
          else if (cat === '내부') planInternal += planHours;
        }

        if (record?.status === 'hidden') return;

        const recStartTime = record?.startTime || planStartTime;
        const recEndTime = record?.endTime || planEndTime;
        const recProgram = record?.programCategory || planProgram;
        
        const recTimeStr = (recStartTime && recEndTime) ? \`\${recStartTime}~\${recEndTime}\` : '';
        const recHours = calculateDurationHours(recStartTime, recEndTime);
        
        if (recTimeStr && recProgram) {
          recordTexts.push(\`\${recTimeStr} \${recProgram}\`);
          
          const cat = getSlotCategory(recProgram);
          if (cat === '송영') dailyTrans += recHours;
          else if (cat === '외부') dailyExternal += recHours;
          else if (cat === '협력') dailyCoop += recHours;
          else if (cat === '내부') dailyInternal += recHours;
        }
      });

      const hasCustomRecord = dayRecords.some(r => r.beneficiaryId === selectedClient && (r.status === 'completed' || r.status === 'hidden'));

      if (!hasNote && !hasCustomRecord) {
        recordTexts = [...planTexts];
        dailyInternal = planInternal;
        dailyExternal = planExternal;
        dailyCoop = planCoop;
        dailyTrans = planTrans;
      }

      tInternal += dailyInternal;
      tExternal += dailyExternal;
      tCoop += dailyCoop;
      tTrans += dailyTrans;
      tPlanned += dailyPlannedTime;

      return {
        date: day,
        dayStr: format(day, 'd'),
        dayOfWeek: format(day, 'EEE', { locale: ko }),
        provider: dailyNoteRecord?.substituteStaffName || assignedStaff?.name || '',
        planText: planTexts.join('\\n'),
        recordText: recordTexts.join('\\n'),
        noteText: noteText,
        dailyInternal,
        dailyExternal,
        dailyCoop,
        dailyTrans
      };
    });

    const tActivity = tInternal + tExternal + tCoop + tTrans;
    const pTime = tInternal + tExternal + tCoop;

    return {
      rows: generatedRows,
      totalPlannedTime: tPlanned,
      totalInternalTime: tInternal,
      totalExternalTime: tExternal,
      totalCoopTime: tCoop,
      totalTransTime: tTrans,
      totalActivityTime: tActivity,
      programTime: pTime
    };
  }, [daysInMonth, selectedClient, plansByDate, recordsByDate, holidays, activeTemplate, matching, programs, assignedStaff]);`;

content = content.slice(0, startIndex) + replacement + content.slice(endIndex);
fs.writeFileSync(path, content, 'utf8');
console.log('Success');

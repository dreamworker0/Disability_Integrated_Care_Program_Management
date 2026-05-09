import { differenceInMinutes, parse } from 'date-fns';

export const DEFAULT_TEMPLATE = [
  { name: '오전송영', startTime: '09:00', endTime: '09:30' },
  { name: '오전', startTime: '09:30', endTime: '12:00' },
  { name: '점심', startTime: '12:00', endTime: '13:00' },
  { name: '오후1', startTime: '13:00', endTime: '15:00' },
  { name: '오후2', startTime: '15:00', endTime: '17:30' },
  { name: '오후송영', startTime: '17:30', endTime: '18:00' }
];

export const calculateDurationHours = (start: string, end: string) => {
  if (!start || !end) return 0;
  try {
    const s = parse(start, 'HH:mm', new Date());
    const e = parse(end, 'HH:mm', new Date());
    const diff = differenceInMinutes(e, s);
    return diff > 0 ? diff / 60 : 0;
  } catch {
    return 0;
  }
};

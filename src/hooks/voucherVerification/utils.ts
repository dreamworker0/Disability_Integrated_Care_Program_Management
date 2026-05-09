import { parse, differenceInMinutes } from 'date-fns';

export const REQUIRED_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영'];
export const DEFAULT_TIMES: Record<string, { start: string, end: string }> = {
  '오전송영': { start: '09:00', end: '09:30' },
  '오전': { start: '09:30', end: '12:00' },
  '점심': { start: '12:00', end: '13:00' },
  '오후1': { start: '13:00', end: '15:00' },
  '오후2': { start: '15:00', end: '17:30' },
  '오후송영': { start: '17:30', end: '18:00' }
};

export const calculateDurationHours = (start?: string, end?: string) => {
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

export interface VoucherRow {
    seq: number;
    approvedAt: string;
    paymentType?: string;
    businessType?: string;
    serviceType: string;
    beneficiaryName: string;
    targetPersonnel?: string;
    providerName?: string;
    amount: number;
    usedHours: number;
    startTime?: string;
    endTime?: string;
    paymentMethod?: string;
    retroactiveReason?: string;
}

export function parseAmount(val: unknown): number {
    if (typeof val === 'number') return val;
    const str = String(val || '0').replace(/[^0-9.-]+/g, '');
    return Number(str) || 0;
}

/** 430 -> 4시간 30분(4.5), 600 -> 6시간(6.0), 30 -> 30분(0.5) */
export function parseUsedHours(val: unknown): number {
    const raw = Number(val || 0);
    if (isNaN(raw) || raw === 0) return 0;
    
    const hours = Math.floor(raw / 100);
    const minutes = raw % 100;
    return hours + (minutes / 60);
}

export function parseDateString(val: unknown): string {
    if (!val) return '';
    if (typeof val === 'number' && val > 20000) {
        const excelEpoch = new Date(Date.UTC(1899, 11, 30));
        const dt = new Date(excelEpoch.getTime() + val * 86400000);
        return dt.toISOString().split('T')[0];
    }
    let str = String(val).trim();
    str = str.replace(/\.\s*/g, '-').replace(/-+$/, '');
    return str;
}

/** 엑셀 데이터에서 yyyy-MM 감지 */
export function detectYearMonth(rows: VoucherRow[]): string {
    const today = new Date();
    const fallback = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const first = rows.find(r => r.approvedAt && r.approvedAt.length >= 7);
    if (!first) return fallback;
    return first.approvedAt.substring(0, 7);
}

export function getRowYearMonth(row: VoucherRow, fallback: string): string {
    let dateStr = '';
    // startTime에서 yyyy-MM 추출 시도
    if (row.startTime) {
        const stStr = String(row.startTime).trim();
        const numVal = Number(stStr);
        if (!isNaN(numVal) && numVal > 20000) {
            const excelEpoch = new Date(Date.UTC(1899, 11, 30));
            const dt = new Date(excelEpoch.getTime() + numVal * 86400000);
            dateStr = dt.toISOString().split('T')[0];
        } else {
            dateStr = stStr.substring(0, 10).replace(/[\\/.]/g, '-');
        }
    }
    
    if (/^\d{4}-\d{2}/.test(dateStr)) {
        return dateStr.substring(0, 7);
    }
    
    // approvedAt에서 추출 시도
    if (row.approvedAt && /^\d{4}-\d{2}/.test(row.approvedAt)) {
        return row.approvedAt.substring(0, 7);
    }
    
    return fallback;
}

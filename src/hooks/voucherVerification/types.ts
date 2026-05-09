export interface VoucherPayment {
    id: string;
    orgId: string;
    yearMonth: string;
    approvedAt: string;
    beneficiaryName: string;
    serviceType: string;
    paymentType?: string;
    usedHours: number;
    amount: number;
    cardNumber?: string;
    note?: string;
    startTime?: string;
    retroactiveReason?: string;
}

export interface VerificationRow {
    date: string;
    beneficiaryName: string;
    voucherHours: number;
    activityHours: number;
    status: 'MATCH' | 'MISMATCH' | 'MISSING_RECORD' | 'MISSING_VOUCHER';
    employeeName?: string;
}

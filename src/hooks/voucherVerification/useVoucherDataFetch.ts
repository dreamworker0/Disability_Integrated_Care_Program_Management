import { useState, useEffect } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getActivityPlansByMonth } from '../../lib/firestore/activityPlans';
import { getActivityRecordsByMonth } from '../../lib/firestore/activityRecords';
import { getBeneficiaries } from '../../lib/firestore/beneficiaries';
import { getClassMatchings } from '../../lib/firestore/classMatchings';
import { getOrganizationMembers } from '../../lib/firestore/users';
import { getOrganization } from '../../lib/firestore/organizations';
import { fetchPublicHolidays } from '../../lib/holidayApi';
import { toast } from 'react-hot-toast';
import { logger } from '../../lib/logger';
import type { VoucherPayment } from './types';

export function useVoucherDataFetch(orgId: string, yearMonth: string) {
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<any>(null);

    useEffect(() => {
        const fetchData = async () => {
            if (!orgId) return;
            setLoading(true);
            try {
                // 1. 바우처 데이터 로드
                const vSnap = await getDocs(query(
                    collection(db, 'voucherPayments'),
                    where('orgId', '==', orgId),
                    where('yearMonth', '==', yearMonth)
                ));
                const vouchers = vSnap.docs.map(d => ({ id: d.id, ...d.data() } as VoucherPayment));

                // 2. Activity Plans 기반 데이터 로드
                const yYear = parseInt(yearMonth.split('-')[0]);
                const [plans, records, beneficiaries, classMatchings, employees, holidays, orgData] = await Promise.all([
                    getActivityPlansByMonth(orgId, yearMonth),
                    getActivityRecordsByMonth(orgId, yearMonth),
                    getBeneficiaries(orgId),
                    getClassMatchings(orgId, yearMonth),
                    getOrganizationMembers(orgId),
                    fetchPublicHolidays(yYear),
                    getOrganization(orgId)
                ]);

                setData({
                    vouchers,
                    plans,
                    records,
                    beneficiaries,
                    classMatchings,
                    employees,
                    holidays,
                    orgData
                });
            } catch (error) {
                logger.error('검증 데이터 로드 실패:', error);
                toast.error('검증 데이터 로드 실패:');
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, [orgId, yearMonth]);

    return { data, loading };
}

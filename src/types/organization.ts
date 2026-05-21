/**
 * 기관 (Organizations) 타입 정의
 */
import type { FirestoreDoc, TimestampField } from './common';
import type { AdminMenuKey, EmployeeMenuPermission } from '../config/adminMenuRegistry';

export type OrgStatus = 'pending' | 'approved' | 'rejected' | 'deleted';

export interface Organization extends FirestoreDoc {
    name: string;
    address?: string;
    phone?: string;
    representativeName?: string;
    adminEmail?: string;
    applicantUid: string;
    applicantEmail?: string;
    applicantName?: string;
    applicantPhone?: string;
    message?: string;
    approvalLine?: { title: string }[];
    hideApprovalLine?: boolean;
    status: OrgStatus;
    inviteCode?: string;
    uniqueNumber?: string;
    uniqueNumberImageUrl?: string;
    beneficiaryGroups?: string[];
    groupHistory?: { yearMonth: string; groups: string[] }[];
    departments?: string[];
    excludeWeekends?: boolean;
    excludeHolidays?: boolean;
    dailyPlanTemplate?: {
        id: string;
        name: string;
        startTime: string;
        endTime: string;
    }[];
    cityHoursDefault?: number;
    /** 직원에게 위임된 관리자 메뉴 권한 (메뉴별 read/write). 키 누락 시 '안 보임'. */
    employeeMenuPermissions?: Partial<Record<AdminMenuKey, EmployeeMenuPermission>>;
    aiVerified?: boolean;
    aiVerifyDetail?: {
        documentType?: string;
        uniqueNumber?: string;
        extractedName?: string;
        nameMatch?: boolean;
        address?: string;
        rejected?: boolean;
        reason?: string;
    };
    createdAt?: TimestampField;
    approvedAt?: TimestampField;
    rejectedAt?: TimestampField;
    deletedAt?: TimestampField | null;
    firstEmployeeRegisteredAt?: TimestampField;
    timeToFirstEmployeeDays?: number;
}

/** createOrganization에 전달할 데이터 */
export type CreateOrgData = Omit<Organization, 'id' | 'status' | 'createdAt' | 'approvedAt' | 'rejectedAt' | 'deletedAt' | 'inviteCode'>;

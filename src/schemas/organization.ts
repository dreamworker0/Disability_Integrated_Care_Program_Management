import { z } from 'zod';
import { timestampSchema } from './common';

export const orgStatusSchema = z.enum(['pending', 'approved', 'rejected', 'deleted', 'withdrawn']);

export const dailyPlanTemplateItemSchema = z.object({
    id: z.string().catch(''),
    name: z.string().catch(''),
    startTime: z.string().catch(''),
    endTime: z.string().catch(''),
});

export const organizationSchema = z.object({
    id: z.string().catch(''),
    name: z.string().catch(''),
    address: z.string().optional().catch(undefined),
    // 주소 지오코딩 좌표 — 슈퍼관리자 대시보드 지도/좌표 등록에서 사용.
    // 문자열 좌표(기존/수동 입력)는 coerce 로 받되, 빈 문자열·null 은 undefined 로 먼저 걸러
    // z.coerce.number 가 0 으로 바꿔 Null Island(0,0)로 저장되는 부작용을 막는다.
    lat: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().optional()).catch(undefined),
    lng: z.preprocess((v) => (v === '' || v === null ? undefined : v), z.coerce.number().optional()).catch(undefined),
    phone: z.string().optional().catch(undefined),
    representativeName: z.string().optional().catch(undefined),
    adminEmail: z.string().optional().catch(undefined),
    applicantUid: z.string().catch(''),
    applicantEmail: z.string().optional().catch(undefined),
    applicantName: z.string().optional().catch(undefined),
    applicantPhone: z.string().optional().catch(undefined),
    message: z.string().optional().catch(undefined),
    approvalLine: z.array(z.object({ title: z.string().catch('') })).optional().catch(undefined),
    hideApprovalLine: z.boolean().optional().catch(undefined),
    status: orgStatusSchema.catch('pending'),
    inviteCode: z.string().optional().catch(undefined),
    uniqueNumber: z.string().optional().catch(undefined),
    // 고유번호증: 객체 경로만 저장한다. uniqueNumberImageUrl(토큰 URL)은 과거 문서 호환용 —
    // 정리 스케줄러·마이그레이션 스크립트가 지운다(src/lib/certificate.ts 참고).
    uniqueNumberImagePath: z.string().optional().catch(undefined),
    uniqueNumberImageUrl: z.string().optional().catch(undefined),
    aiVerified: z.boolean().optional().catch(undefined),
    aiVerifyDetail: z.object({
        documentType: z.string().optional().catch(undefined),
        // 접수 전 서류 판별(orgDocumentPolicy)이 쓰는 정규화 값. 자유 문자열인 documentType 과 달리
        // 폐쇄 목록이라 재판정에 그대로 쓸 수 있다. 2026-08-13 이전 문서에는 없다.
        documentCategory: z.string().optional().catch(undefined),
        entityType: z.string().optional().catch(undefined),
        legible: z.boolean().optional().catch(undefined),
        uniqueNumber: z.string().optional().catch(undefined),
        extractedName: z.string().optional().catch(undefined),
        nameMatch: z.boolean().optional().catch(undefined),
        address: z.string().optional().catch(undefined),
        rejected: z.boolean().optional().catch(undefined),
        reason: z.string().optional().catch(undefined),
    }).optional().catch(undefined),
    createdAt: timestampSchema.optional().catch(undefined),
    approvedAt: timestampSchema.optional().catch(undefined),
    rejectedAt: timestampSchema.optional().catch(undefined),
    // 반려 사유 — superAdmin 이 거절 시 선택/입력한다. 코드는 lib/constants 의
    // ORG_REJECTION_REASONS 키이며, 신청자 알림톡(UJ_8528) 문구를 서버가 이 값으로 조립한다.
    rejectionReasonCode: z.string().optional().catch(undefined),
    rejectionReasonDetail: z.string().optional().catch(undefined),
    deletedAt: timestampSchema.nullable().optional().catch(null),
    withdrawnAt: timestampSchema.nullable().optional().catch(null),
    withdrawalReason: z.string().optional().catch(undefined),
    withdrawalReasonDetail: z.string().optional().catch(undefined),
    withdrawnBy: z.string().optional().catch(undefined),
    firstEmployeeRegisteredAt: timestampSchema.optional().catch(undefined),
    timeToFirstEmployeeDays: z.number().optional().catch(undefined),
    beneficiaryGroups: z.array(z.string()).optional().catch(undefined),
    groupHistory: z.array(z.object({
        yearMonth: z.string().catch(''),
        groups: z.array(z.string()).catch([]),
    })).optional().catch(undefined),
    departments: z.array(z.string()).optional().catch(undefined),
    /**
     * 시작 가이드(온보딩 위자드)를 이 기관이 이미 마쳤는지. 조직 단위 사실이므로
     * 기기(localStorage)가 아니라 기관 문서에 둔다 — 한 관리자가 건너뛰면 같은 기관의
     * 다른 관리자·다른 기기에서도 반영돼야 하고, 기관을 옮긴 사용자에게 새 기관의
     * 안내가 그대로 떠야 한다. 값은 ISO 문자열(닫은 시각).
     */
    onboardingDismissedAt: z.string().optional().catch(undefined),
    excludeWeekends: z.boolean().optional().catch(undefined),
    excludeHolidays: z.boolean().optional().catch(undefined),
    dailyPlanTemplate: z.array(dailyPlanTemplateItemSchema).optional().catch(undefined),
    cityHoursDefault: z.coerce.number().optional().catch(undefined),
    employeeMenuPermissions: z.record(z.string(), z.enum(['read', 'write'])).optional().catch(undefined),
    /**
     * 기관 직인(도장) 이미지. 활동계획·기록지 출력 푸터의 '(인)' 자리에 합성한다.
     * Storage URL이 아니라 data URI(PNG)로 저장한다 — 과거 출력이 html2canvas 캡처였을 때
     * Storage 이미지가 버킷 CORS 미설정 시 캔버스를 오염시켜 직인이 누락됐다. 네이티브 인쇄로
     * 전환된 지금도 외부 이미지 로드 실패 없이 즉시 렌더되도록 data URI 를 유지한다(투명 배경 보존 위해 PNG).
     */
    // 빈 문자열("")은 직인 삭제 상태의 정상 값이므로 허용한다(handleSealDelete가 ""로 저장).
    // 빈 문자열을 막으면 삭제 후 로드 시 검증 실패→.catch(undefined) 예외 경로에 의존하게 된다.
    sealImageDataUrl: z.string().regex(/^$|^data:image\/(png|jpeg|jpg|gif);base64,/, "올바른 이미지 data URI 형식이 아닙니다.").optional().catch(undefined),
});

export type OrganizationSchemaType = z.infer<typeof organizationSchema>;

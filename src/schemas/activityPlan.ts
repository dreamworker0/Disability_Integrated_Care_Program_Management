import { z } from 'zod';

export const ActivityPlanSchema = z.object({
  id: z.string().catch(''),
  orgId: z.string().catch(''),
  date: z.string().catch(''),
  
  // -- (집단) 주간활동/방과후활동 등의 경우 --
  group: z.string().nullish().catch(null),
  program: z.string().nullish().catch(null),
  programId: z.string().nullish().catch(null),
  timeSlot: z.string().nullish().catch(null),

  // -- (1:1) 활동지원서비스의 경우 --
  staffUid: z.string().nullish().catch(null),
  beneficiaryId: z.string().nullish().catch(null),
  startTime: z.string().nullish().catch(null), // 'HH:mm'
  endTime: z.string().nullish().catch(null),   // 'HH:mm'
  activityType: z.string().nullish().catch(null),

  // -- 활동기록(실적 입력) 필드 --
  clientId: z.string().nullish().catch(null),
  clientName: z.string().nullish().catch(null),
  status: z.enum(['planned', 'completed', 'absent', 'hidden']).nullish().catch('planned'),
  programCategory: z.string().nullish().catch(null),
  substituteStaffUid: z.string().nullish().catch(null),
  substituteStaffName: z.string().nullish().catch(null),
  recordDetail: z.string().nullish().catch(null),
  note: z.string().nullish().catch(null),
  planTitle: z.string().nullish().catch(null), // 구버전 호환용

  createdBy: z.string().catch(''),
  createdAt: z.string().catch(''),
  updatedAt: z.string().catch(''),
});

/** 활동계획 타입 (집단 프로그램 및 1:1 활동지원 겸용) */
export type ActivityPlan = z.infer<typeof ActivityPlanSchema>;

export const ActivityPlanFormDataSchema = ActivityPlanSchema.omit({
  id: true,
  orgId: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
});

export type ActivityPlanFormData = z.infer<typeof ActivityPlanFormDataSchema>;

export const TIME_SLOTS = ['오전송영', '오전', '점심', '오후1', '오후2', '오후송영', '기타'] as const;
export type TimeSlot = string;

import { z } from 'zod';

export const GroupSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  yearMonth: z.string().regex(/^\d{4}-\d{2}$/, "YYYY-MM 형식이어야 합니다."),
  groupName: z.string().min(1, "반 이름은 필수입니다."),
  beneficiaryIds: z.array(z.string()),
  staffIds: z.array(z.string()),
  planHoursReductionReason: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string()
});

/** 반 편성 타입 */
export type Group = z.infer<typeof GroupSchema>;

export type GroupFormData = Omit<Group, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>;

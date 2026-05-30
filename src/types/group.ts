import { z } from 'zod';
import { dateStringOrTimestamp } from '../schemas/common';

// 읽기(fromDoc) 안전 파싱용 — 모든 필드에 .catch 폴백을 두어 렌더 크래시를 방지한다.
// 쓰기(form) 검증은 GroupFormData 타입과 UI 단에서 담당한다.
export const GroupSchema = z.object({
  id: z.string().catch(''),
  orgId: z.string().catch(''),
  yearMonth: z.string().regex(/^\d{4}-\d{2}$/, "YYYY-MM 형식이어야 합니다.").catch(''),
  groupName: z.string().catch('이름 없음'),
  beneficiaryIds: z.array(z.string()).catch([]),
  staffIds: z.array(z.string()).catch([]),
  planHoursReductionReason: z.string().optional().catch(undefined),
  createdAt: dateStringOrTimestamp.catch(''),
  updatedAt: dateStringOrTimestamp.catch('')
});

/** 반 편성 타입 */
export type Group = z.infer<typeof GroupSchema>;

export type GroupFormData = Omit<Group, 'id' | 'orgId' | 'createdAt' | 'updatedAt'>;

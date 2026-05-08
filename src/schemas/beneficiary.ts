import { z } from 'zod';

export const BeneficiarySchema = z.object({
  id: z.string().catch(''),
  orgId: z.string().catch(''),
  name: z.string().min(1, "이름은 필수입니다.").catch('이름 없음'),
  birthDate: z.string().catch(''),
  gender: z.enum(['남', '여']).catch('남'),
  allottedHours: z.union([z.literal(132), z.literal(176)]).catch(132),
  disabilityType: z.string().catch(''),
  group: z.string().optional().catch(undefined),
  emoji: z.string().optional().catch(undefined),
  note: z.string().optional().catch(undefined),
  registrationDate: z.string().optional().or(z.literal('')).catch(''),
  isActive: z.boolean().catch(true),
  assignedStaffUids: z.array(z.string()).optional().catch([]),
  dailyPlanTemplateId: z.string().optional().catch(undefined),
  createdAt: z.string().catch(''),
  updatedAt: z.string().catch('')
});

/** 이용자(수급자) 타입 */
export type Beneficiary = z.infer<typeof BeneficiarySchema>;

export const BeneficiaryFormDataSchema = BeneficiarySchema.omit({
  id: true,
  orgId: true,
  createdAt: true,
  updatedAt: true
});

export type BeneficiaryFormData = z.infer<typeof BeneficiaryFormDataSchema>;

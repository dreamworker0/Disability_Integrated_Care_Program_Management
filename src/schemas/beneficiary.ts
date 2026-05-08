import { z } from 'zod';
import { withCatchLog } from './common';

export const BeneficiarySchema = z.object({
  id: z.string().catch(withCatchLog('')),
  orgId: z.string().catch(withCatchLog('')),
  name: z.string().min(1, "이름은 필수입니다.").catch(withCatchLog('이름 없음')),
  birthDate: z.string().catch(withCatchLog('')),
  gender: z.enum(['남', '여']).catch(withCatchLog<'남'>('남')),
  allottedHours: z.union([z.literal(132), z.literal(176)]).catch(withCatchLog<132>(132)),
  disabilityType: z.string().catch(withCatchLog('')),
  group: z.string().optional().catch(withCatchLog(undefined)),
  emoji: z.string().optional().catch(withCatchLog(undefined)),
  note: z.string().optional().catch(withCatchLog(undefined)),
  registrationDate: z.string().optional().or(z.literal('')).catch(withCatchLog('')),
  isActive: z.boolean().catch(withCatchLog(true)),
  assignedStaffUids: z.array(z.string()).optional().catch(withCatchLog<string[]>([])),
  dailyPlanTemplateId: z.string().optional().catch(withCatchLog(undefined)),
  createdAt: z.string().catch(withCatchLog('')),
  updatedAt: z.string().catch(withCatchLog(''))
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

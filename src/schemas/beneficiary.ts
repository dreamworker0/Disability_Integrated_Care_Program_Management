import { z } from 'zod';
import { withCatchLog } from './common';

import { Timestamp } from 'firebase/firestore';

const dateStringOrTimestamp = z.union([
  z.string(),
  z.custom<Timestamp>((val) => val && typeof (val as any).toDate === 'function').transform(t => t.toDate().toISOString()),
  z.date().transform(d => d.toISOString())
]);

export const BeneficiarySchema = z.object({
  id: z.string().catch(withCatchLog('')),
  orgId: z.string().catch(withCatchLog('')),
  name: z.string().min(1, "이름은 필수입니다.").catch(withCatchLog('이름 없음')),
  birthDate: dateStringOrTimestamp.catch(withCatchLog('')),
  gender: z.string().catch(withCatchLog<'남'>('남')),
  allottedHours: z.coerce.number().catch(withCatchLog<132>(132)),
  cityHours: z.coerce.number().optional().catch(withCatchLog(undefined)),
  disabilityType: z.string().catch(withCatchLog('')),
  group: z.string().optional().catch(withCatchLog(undefined)),
  emoji: z.string().optional().catch(withCatchLog(undefined)),
  note: z.string().optional().catch(withCatchLog(undefined)),
  registrationDate: dateStringOrTimestamp.optional().or(z.literal('')).catch(withCatchLog('')),
  isActive: z.boolean().catch(withCatchLog(true)),
  assignedStaffUids: z.array(z.string()).optional().catch(withCatchLog<string[]>([])),
  dailyPlanTemplateId: z.string().optional().catch(withCatchLog(undefined)),
  createdAt: dateStringOrTimestamp.catch(withCatchLog('')),
  updatedAt: dateStringOrTimestamp.catch(withCatchLog(''))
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

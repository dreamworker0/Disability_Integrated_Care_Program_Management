import { z } from 'zod';

/** 대분류 enum */
export const PROGRAM_MAIN_CATEGORIES = ['내부', '외부', '협력', '송영', '기타'] as const;
export type ProgramMainCategory = (typeof PROGRAM_MAIN_CATEGORIES)[number];

export const ProgramSchema = z.object({
  id: z.string().catch(''),
  orgId: z.string().catch(''),
  subCategory: z.string().catch(''),
  midCategory: z.string().catch(''),
  mainCategory: z.string().catch('기타'),
  isActive: z.boolean().catch(true),
  createdAt: z.string().catch('')
});

/** 프로그램 분류표 타입 */
export type Program = z.infer<typeof ProgramSchema>;

export const ProgramFormDataSchema = ProgramSchema.omit({
  id: true,
  orgId: true,
  createdAt: true
});

export type ProgramFormData = z.infer<typeof ProgramFormDataSchema>;

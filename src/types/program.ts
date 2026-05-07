/** 프로그램 분류표 타입 */
export interface Program {
  id: string;
  orgId: string;
  subCategory: string;   // 소분류 (예: '요리(간식 및 쿠킹)')
  midCategory: string;   // 중분류 (예: '일상')
  mainCategory: string;  // 대분류 (예: '내부' | '외부' | '협력' | '송영' | '기타')
  isActive: boolean;
  createdAt: string;
}

export type ProgramFormData = Omit<Program, 'id' | 'orgId' | 'createdAt'>;

/** 대분류 enum */
export const PROGRAM_MAIN_CATEGORIES = ['내부', '외부', '협력', '송영', '기타'] as const;
export type ProgramMainCategory = (typeof PROGRAM_MAIN_CATEGORIES)[number];

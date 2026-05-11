import { useMemo } from 'react';
import type { Program } from '../../types/program';
import { PROGRAM_MAIN_CATEGORIES } from '../../types/program';

export function useProgramCalculations(programs: Program[], searchTerm: string) {
  const filteredPrograms = useMemo(() => {
    return programs.filter(p =>
      p.subCategory.includes(searchTerm) ||
      (p.midCategory || '').includes(searchTerm) ||
      p.mainCategory.includes(searchTerm)
    );
  }, [programs, searchTerm]);

  const grouped = useMemo(() => {
    // 1. 기존 상수 카테고리에 대한 그룹 생성
    const groups: { category: string; items: Program[] }[] = PROGRAM_MAIN_CATEGORIES.map(cat => ({
      category: cat,
      items: filteredPrograms.filter(p => p.mainCategory === cat),
    }));

    // 2. 상수 카테고리에 정의되지 않은 카테고리를 가진 항목 처리
    const unknownItems = filteredPrograms.filter(
      p => !PROGRAM_MAIN_CATEGORIES.includes(p.mainCategory as typeof PROGRAM_MAIN_CATEGORIES[number])
    );
    
    if (unknownItems.length > 0) {
      const unknownCategories = Array.from(new Set(unknownItems.map(p => p.mainCategory)));
      unknownCategories.forEach(cat => {
        groups.push({
          category: cat ? `${cat} (미분류)` : '미분류',
          items: unknownItems.filter(p => p.mainCategory === cat)
        });
      });
    }

    return groups.filter(g => g.items.length > 0);
  }, [filteredPrograms]);

  return { filteredPrograms, grouped };
}

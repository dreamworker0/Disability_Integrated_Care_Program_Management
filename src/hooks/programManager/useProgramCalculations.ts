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
    return PROGRAM_MAIN_CATEGORIES.map(cat => ({
      category: cat,
      items: filteredPrograms.filter(p => p.mainCategory === cat),
    })).filter(g => g.items.length > 0);
  }, [filteredPrograms]);

  return { filteredPrograms, grouped };
}

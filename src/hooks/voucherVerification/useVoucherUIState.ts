import { useState, useMemo, useEffect, useRef } from 'react';
import type { VerificationRow } from './types';

export function getYearMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function useVoucherUIState(rows: VerificationRow[]) {
    const [yearMonth, setYearMonth] = useState(getYearMonth());
    const [searchName, setSearchName] = useState('');
    const [showAutocomplete, setShowAutocomplete] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(-1);
    const searchRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
                setShowAutocomplete(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const uniqueBeneficiaryNames = useMemo(() => {
        const names = Array.from(new Set(rows.map(r => r.beneficiaryName)));
        return names.sort((a, b) => a.localeCompare(b));
    }, [rows]);

    const autocompleteOptions = useMemo(() => {
        if (!searchName.trim()) return uniqueBeneficiaryNames;
        return uniqueBeneficiaryNames.filter(name => name.includes(searchName.trim()));
    }, [searchName, uniqueBeneficiaryNames]);

    useEffect(() => {
        setSelectedIndex(-1);
    }, [autocompleteOptions]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!showAutocomplete && e.key === 'ArrowDown') {
            setShowAutocomplete(true);
            return;
        }

        if (!showAutocomplete) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex(prev => (prev < autocompleteOptions.length - 1 ? prev + 1 : prev));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex(prev => (prev > 0 ? prev - 1 : -1));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (selectedIndex >= 0 && selectedIndex < autocompleteOptions.length) {
                setSearchName(autocompleteOptions[selectedIndex]);
                setShowAutocomplete(false);
                setSelectedIndex(-1);
            }
        } else if (e.key === 'Escape') {
            setShowAutocomplete(false);
            setSelectedIndex(-1);
        }
    };
    
    const filteredRows = useMemo(() => {
        if (!searchName.trim()) return rows;
        return rows.filter(r => r.beneficiaryName.includes(searchName.trim()));
    }, [rows, searchName]);

    const displayStats = useMemo(() => {
        let matchCount = 0;
        let mismatchCount = 0;
        let missingRecordCount = 0;
        let missingVoucherCount = 0;
        
        filteredRows.forEach(r => {
            if (r.status === 'MATCH') matchCount++;
            else if (r.status === 'MISMATCH') mismatchCount++;
            else if (r.status === 'MISSING_RECORD') missingRecordCount++;
            else if (r.status === 'MISSING_VOUCHER') missingVoucherCount++;
        });

        return { matchCount, mismatchCount, missingRecordCount, missingVoucherCount };
    }, [filteredRows]);

    const handlePrevMonth = () => {
        const [y, m] = yearMonth.split('-').map(Number);
        const d = new Date(y, m - 2, 1);
        setYearMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    };

    const handleNextMonth = () => {
        const [y, m] = yearMonth.split('-').map(Number);
        const d = new Date(y, m, 1);
        setYearMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    };

    return {
        yearMonth, setYearMonth,
        searchName, setSearchName,
        showAutocomplete, setShowAutocomplete,
        selectedIndex, setSelectedIndex,
        searchRef,
        autocompleteOptions,
        handleKeyDown,
        filteredRows,
        displayStats,
        handlePrevMonth, handleNextMonth
    };
}

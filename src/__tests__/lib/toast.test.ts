import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { toast } from '../../lib/toast';
import { useToastStore } from '../../store/useToastStore';

describe('lib/toast — 화면에 그려지는 토스트 스토어로 보낸다', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        useToastStore.setState({ toasts: [] });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('success/error 가 useToastStore 에 쌓인다', () => {
        toast.success('저장됨');
        toast.error('실패함');
        const toasts = useToastStore.getState().toasts;
        expect(toasts.map(t => [t.type, t.message])).toEqual([
            ['success', '저장됨'],
            ['error', '실패함'],
        ]);
    });

    it('같은 id 는 누적되지 않고 최신 것으로 교체된다', () => {
        toast.success('저장되었습니다.', { id: 'auto-save' });
        toast.success('저장되었습니다.', { id: 'auto-save' });
        toast.error('다른 알림');
        const toasts = useToastStore.getState().toasts;
        expect(toasts).toHaveLength(2);
        expect(toasts.filter(t => t.key === 'auto-save')).toHaveLength(1);
    });

    it('duration 이 지나면 사라진다', () => {
        toast.success('잠깐', { duration: 1000 });
        expect(useToastStore.getState().toasts).toHaveLength(1);
        vi.advanceTimersByTime(1000);
        expect(useToastStore.getState().toasts).toHaveLength(0);
    });
});

describe('react-hot-toast 재도입 금지 (do-not-reintroduce R17)', () => {
    // <Toaster /> 가 마운트된 적이 없어 react-hot-toast 알림은 화면에 나오지 않았다.
    // ESLint 가 1차로 막지만, eslint-disable 로 우회해도 여기서 걸린다.
    function walk(dir: string): string[] {
        return readdirSync(dir).flatMap(name => {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) return name === '__tests__' ? [] : walk(p);
            return /\.(ts|tsx)$/.test(name) ? [p] : [];
        });
    }

    it('src 운영 코드에 react-hot-toast import 가 없다', () => {
        const offenders = walk(join(process.cwd(), 'src')).filter(f =>
            /from\s+['"]react-hot-toast['"]/.test(readFileSync(f, 'utf8')),
        );
        expect(offenders).toEqual([]);
    });
});

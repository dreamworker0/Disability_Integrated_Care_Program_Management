/**
 * useOrgApplication — 제출 결과 처리 테스트
 *
 * 서버(submitOrgApplication)가 서류 부적격으로 접수를 거부하면 `failed-precondition` 과 함께
 * "무엇이 잘못됐고 무엇을 올려야 하는지"를 문장으로 내려준다. 이 문구를 일반 오류 문구로 덮으면
 * 신청자는 접수가 왜 안 되는지 알 방법이 없어져 차단 기능 자체가 민원이 된다 — 그 회귀를 막는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mockCallable = vi.fn();

vi.mock('firebase/functions', () => ({
    httpsCallable: () => mockCallable,
}));

vi.mock('../../lib/firebase', () => ({
    auth: { currentUser: null },
    firebaseFunctions: {},
}));

// 압축은 Web Worker 를 쓰므로 jsdom 에서 끝나지 않는다 — 원본을 그대로 돌려주는 스텁으로 대체.
vi.mock('browser-image-compression', () => ({
    default: (file: File) => Promise.resolve(file),
}));

import useOrgApplication, { isMobilePhoneNumber } from '../../hooks/useOrgApplication';

/** 폼 필수값을 채우고 증빙 파일을 선택한 상태로 만든다. */
function fillForm(result: { current: ReturnType<typeof useOrgApplication> }) {
    const file = new File(['x'], 'cert.jpg', { type: 'image/jpeg' });
    act(() => {
        result.current.handleChange({ target: { name: 'orgName', value: '행복복지관' } } as never);
        result.current.handleChange({ target: { name: 'applicantName', value: '홍길동' } } as never);
        result.current.handleChange({ target: { name: 'applicantEmail', value: 'a@b.kr' } } as never);
        result.current.handlePhoneChange({ target: { value: '01012345678' } } as never);
    });
    act(() => {
        result.current.handleImageChange({ target: { files: [file] } } as never);
    });
}

const submitEvent = { preventDefault: () => {} } as React.FormEvent<HTMLFormElement>;

describe('useOrgApplication — 제출 실패 처리', () => {
    beforeEach(() => {
        mockCallable.mockReset();
        // jsdom 에는 createObjectURL 이 없다. URL 전체를 갈아끼우면 다른 코드가 깨지므로 이 메서드만 채운다.
        URL.createObjectURL = () => 'blob:preview';
    });

    it('서류 부적격(failed-precondition)이면 서버 사유를 그대로 보여주고 파일 선택을 비운다', async () => {
        const reason = '사회복지시설신고증(으)로 확인되어 접수할 수 없습니다. 고유번호증 또는 비영리 법인·단체 명의의 사업자등록증을 업로드해주세요.';
        const err = Object.assign(new Error(reason), { code: 'functions/failed-precondition' });
        mockCallable.mockRejectedValue(err);

        const { result } = renderHook(() => useOrgApplication());
        fillForm(result);
        expect(result.current.imageFile).not.toBeNull();

        await act(async () => { await result.current.handleSubmit(submitEvent); });

        expect(result.current.error).toBe(reason);
        expect(result.current.success).toBe(false);
        expect(result.current.imageFile).toBeNull();
    });

    it('그 외 서버 오류는 일반 문구로 안내한다 (내부 메시지 노출 금지)', async () => {
        mockCallable.mockRejectedValue(
            Object.assign(new Error('INTERNAL: firestore write failed at line 42'), { code: 'functions/internal' }),
        );

        const { result } = renderHook(() => useOrgApplication());
        fillForm(result);

        await act(async () => { await result.current.handleSubmit(submitEvent); });

        expect(result.current.error).toBe('신청 중 오류가 발생했습니다. 다시 시도해주세요.');
        // 부적격이 아니므로 올린 파일은 유지된다 — 재시도 시 다시 고를 필요가 없다.
        expect(result.current.imageFile).not.toBeNull();
    });

    it('성공하면 완료 화면으로 전환한다', async () => {
        mockCallable.mockResolvedValue({ data: { success: true } });

        const { result } = renderHook(() => useOrgApplication());
        fillForm(result);

        await act(async () => { await result.current.handleSubmit(submitEvent); });

        expect(result.current.success).toBe(true);
        expect(result.current.error).toBe('');
    });
});

/**
 * 승인되면 초대 코드가 신청자 번호로 카카오 알림톡으로 간다. 유선 번호를 받으면 알림톡이 가지 않으므로
 * 휴대폰 번호만 받는다. 번호가 없을 때도 서버까지 가서 막연한 오류를 받지 않고 화면에서 바로 안내한다.
 */
describe('useOrgApplication — 휴대폰 번호 검증', () => {
    beforeEach(() => {
        mockCallable.mockReset();
        URL.createObjectURL = () => 'blob:preview';
    });

    it.each([
        ['010-1234-5678', true],
        ['01012345678', true],
        ['011-123-4567', true],
        [' 010 1234 5678 ', true],
        ['02-123-4567', false],
        ['031-123-4567', false],
        ['070-1234-5678', false],
        ['1588-1234', false],
        ['010-1234-567', false],
        ['', false],
    ])('isMobilePhoneNumber(%j) → %s', (value, expected) => {
        expect(isMobilePhoneNumber(value)).toBe(expected);
    });

    it('번호를 비우면 서버를 부르지 않고 필수 항목 안내를 보여준다', async () => {
        const { result } = renderHook(() => useOrgApplication());
        fillForm(result);
        act(() => {
            result.current.handlePhoneChange({ target: { value: '' } } as never);
        });

        await act(async () => { await result.current.handleSubmit(submitEvent); });

        expect(result.current.error).toBe('필수 항목을 모두 입력해주세요.');
        expect(mockCallable).not.toHaveBeenCalled();
    });

    it('유선 번호면 서버를 부르지 않고 휴대폰 번호를 요청한다', async () => {
        const { result } = renderHook(() => useOrgApplication());
        fillForm(result);
        act(() => {
            result.current.handlePhoneChange({ target: { value: '0212345678' } } as never);
        });

        await act(async () => { await result.current.handleSubmit(submitEvent); });

        expect(result.current.error).toMatch(/휴대폰 번호/);
        expect(mockCallable).not.toHaveBeenCalled();
    });
});

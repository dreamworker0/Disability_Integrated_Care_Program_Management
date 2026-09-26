/**
 * RejectOrgModal — 기관 신청 거절 시 반려 사유를 받는 모달 (superAdmin 전용)
 *
 * 여기서 고른 사유는 신청자에게 반려 안내 알림톡(UJ_8528)으로 그대로 발송되므로,
 * 실제 발송될 문구를 미리보기로 보여준 뒤 확정받는다.
 * 발송 문구 조립은 서버(sendRejectionAlimtalk)가 담당하고 이 미리보기는 같은 규칙의 재현이다 —
 * lib/constants 의 ORG_REJECTION_REASONS 를 고치면 서버 라벨도 함께 고쳐야 한다.
 */
import { useState, useId } from 'react';
import ModalShell from '../common/ModalShell';
import { ORG_REJECTION_REASONS, type OrgRejectionReason } from '../../lib/constants';

const REASON_ENTRIES = Object.entries(ORG_REJECTION_REASONS) as [OrgRejectionReason, string][];

interface RejectOrgModalProps {
    /** 거절 대상 기관명 */
    orgName: string;
    /** 신청자 전화번호 — 없으면 알림톡을 보낼 수 없다는 안내를 띄운다 */
    applicantPhone?: string;
    isOpen: boolean;
    submitting: boolean;
    onClose: () => void;
    onSubmit: (reasonCode: OrgRejectionReason, reasonDetail: string) => void;
}

export default function RejectOrgModal({
    orgName,
    applicantPhone,
    isOpen,
    submitting,
    onClose,
    onSubmit,
}: RejectOrgModalProps) {
    const [reason, setReason] = useState<OrgRejectionReason | ''>('');
    const [detail, setDetail] = useState('');
    const titleId = useId();

    // '기타'는 라벨만으로는 아무 정보가 없으므로 상세 입력을 필수로 받는다.
    const detailRequired = reason === 'etc';
    const canSubmit = !!reason && (!detailRequired || detail.trim().length > 0) && !submitting;

    const handleClose = () => {
        if (submitting) return;
        setReason('');
        setDetail('');
        onClose();
    };

    const handleSubmit = () => {
        if (!canSubmit || !reason) return;
        onSubmit(reason, detail.trim());
    };

    // 서버가 조립하는 문구와 동일한 규칙: 라벨 + (상세가 있으면 줄바꿈 후 덧붙임)
    const previewReason = reason
        ? (detail.trim() ? `${ORG_REJECTION_REASONS[reason]}\n${detail.trim()}` : ORG_REJECTION_REASONS[reason])
        : '';

    return (
        <ModalShell isOpen={isOpen} onClose={handleClose} ariaLabelledBy={titleId} closeOnBackdrop maxWidthClass="max-w-lg" containerClassName="max-h-[90vh]">
            <div className="p-6 overflow-y-auto">
                <h3 id={titleId} className="text-lg font-bold text-surface-900 dark:text-surface-100 mb-1">기관 신청 거절</h3>
                <p className="text-sm text-surface-500 dark:text-surface-400 mb-5">
                    <span className="font-semibold text-surface-700 dark:text-surface-300">{orgName}</span> 기관의 신청을 거절합니다.
                    선택한 사유는 신청자에게 알림톡으로 발송됩니다.
                </p>

                {/* 거절 사유 */}
                <div className="mb-4">
                    <label htmlFor="reject-reason" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                        거절 사유 <span className="text-red-500">*</span>
                    </label>
                    <select
                        id="reject-reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value as OrgRejectionReason)}
                        className="input w-full"
                        aria-label="거절 사유 선택"
                    >
                        <option value="" disabled>사유를 선택하세요</option>
                        {REASON_ENTRIES.map(([code, label]) => (
                            <option key={code} value={code}>{label}</option>
                        ))}
                    </select>
                </div>

                {/* 상세 사유 */}
                <div className="mb-4">
                    <label htmlFor="reject-detail" className="block text-sm font-medium text-surface-700 dark:text-surface-300 mb-1.5">
                        상세 설명 {detailRequired && <span className="text-red-500">*</span>}
                    </label>
                    <textarea
                        id="reject-detail"
                        value={detail}
                        onChange={(e) => setDetail(e.target.value)}
                        rows={3}
                        maxLength={700}
                        placeholder={detailRequired ? '기타 사유를 입력해주세요' : '(선택) 신청자가 무엇을 고쳐야 하는지 적어주세요'}
                        className="input w-full resize-none"
                        aria-label="상세 거절 사유"
                    />
                    <p className="mt-1 text-xs text-surface-500 dark:text-surface-400">{detail.length}/700자</p>
                </div>

                {/* 발송 문구 미리보기 */}
                {reason && (
                    <div className="mb-5">
                        <p className="text-xs font-semibold text-surface-500 dark:text-surface-400 uppercase tracking-wider mb-1.5">
                            신청자에게 발송될 문구
                        </p>
                        <div
                            className="px-3 py-2.5 rounded-lg bg-surface-50 dark:bg-surface-800 border border-surface-200 dark:border-surface-700 text-sm text-surface-700 dark:text-surface-300 whitespace-pre-wrap"
                            role="note"
                            aria-label="발송될 알림톡 문구 미리보기"
                        >
                            {'■ 반려 사유:\n'}{previewReason}
                        </div>
                    </div>
                )}

                {!applicantPhone && (
                    <div className="mb-5 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 text-xs text-amber-700 dark:text-amber-300">
                        ⚠️ 신청자 전화번호가 없어 알림톡은 발송되지 않습니다. 거절 처리와 사유 기록만 진행됩니다.
                    </div>
                )}

                <div className="flex gap-2 justify-end">
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={submitting}
                        className="btn-ghost btn-sm"
                        aria-label="거절 취소"
                    >
                        취소
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={!canSubmit}
                        className="btn-danger btn-sm"
                        aria-label="거절 확정 및 알림톡 발송"
                    >
                        {submitting ? '처리 중…' : applicantPhone ? '거절하고 알림톡 발송' : '거절하기'}
                    </button>
                </div>
            </div>
        </ModalShell>
    );
}

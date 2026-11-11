/**
 * 전역 확인창 — useConfirmStore 상태를 ConfirmModal 에 연결한다 (App 에 한 번 마운트).
 *
 * ConfirmOptions 의 입력 모드 필드(type·inputLabel·inputPlaceholder·inputDefault)까지 모두 넘긴다.
 * 예전 App 은 이 넷을 빠뜨려 `confirm({ type: 'input' })` 이 입력칸 없는 일반 확인창으로 떴고,
 * 확인을 누르면 입력값 대신 '' 가 돌아갔다.
 */
import ConfirmModal from './ConfirmModal';
import { useConfirmStore } from '../../store/useConfirmStore';

export default function GlobalConfirmModal() {
    const open = useConfirmStore(state => state.open);
    const options = useConfirmStore(state => state.options);
    const handleConfirm = useConfirmStore(state => state.handleConfirm);
    const handleCancel = useConfirmStore(state => state.handleCancel);

    return (
        <ConfirmModal
            open={open}
            title={options.title}
            message={options.message}
            type={options.type}
            inputLabel={options.inputLabel}
            inputPlaceholder={options.inputPlaceholder}
            inputDefault={options.inputDefault}
            confirmText={options.confirmText || '확인'}
            cancelText={options.cancelText || '취소'}
            confirmColor={options.confirmColor || 'primary'}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
        />
    );
}

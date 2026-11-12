import { useEffect } from 'react';
import { toast } from '../../lib/toast';

export default function NetworkStatusManager() {
    useEffect(() => {
        if (typeof window === 'undefined') return;

        const handleOnline = () => {
            toast.success('네트워크가 다시 연결되었습니다. 데이터가 동기화됩니다.', {
                id: 'network-status',
                duration: 4000,
            });
        };

        // 오프라인 안내는 화면 상단의 OfflineBanner 가 오프라인인 동안 계속 보여 준다. 여기서 같은 내용의
        // 토스트를 또 띄우면 배너 바로 위에 겹쳐 배너 문구를 가렸다(2026-11 모바일 화면 점검). 그래서
        // 다시 연결됐을 때의 안내만 토스트로 한다(배너는 그때 사라진다).
        window.addEventListener('online', handleOnline);

        return () => {
            window.removeEventListener('online', handleOnline);
        };
    }, []);

    // 이 컴포넌트는 UI를 그리지 않고 이벤트 리스너만 관리
    return null;
}

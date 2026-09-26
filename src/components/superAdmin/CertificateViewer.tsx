/**
 * CertificateViewer — 고유번호증 사본을 경로로 받아 열람 시점에 URL 을 받아 표시한다.
 * (기관 문서에 토큰 URL 을 저장하지 않기 위함 — src/lib/certificate.ts 참고)
 */
import { useEffect, useState } from 'react';
import DocumentViewer from '../common/DocumentViewer';
import { resolveCertificateUrl } from '../../lib/certificate';
import { logger } from '../../lib/logger';

interface CertificateViewerProps {
    path: string;
    stopPropagation?: boolean;
}

export default function CertificateViewer({ path, stopPropagation }: CertificateViewerProps) {
    const [state, setState] = useState<{ path: string; url?: string; failed?: boolean }>({ path });

    useEffect(() => {
        let cancelled = false;
        resolveCertificateUrl(path)
            .then(url => { if (!cancelled) setState({ path, url }); })
            .catch(err => {
                // 30일 정리 스케줄러가 이미 지웠거나(object-not-found) 권한이 없는 경우
                logger.error('증빙서류 URL 조회 실패:', err);
                if (!cancelled) setState({ path, failed: true });
            });
        return () => { cancelled = true; };
    }, [path]);

    const current = state.path === path ? state : { path };

    if (current.failed) {
        return (
            <p role="alert" className="mt-2 text-sm text-surface-600 dark:text-surface-300">
                증빙서류를 불러오지 못했습니다. 보관 기간(승인·반려 후 30일)이 지나 삭제되었을 수 있습니다.
            </p>
        );
    }
    if (!current.url) {
        return (
            <div role="status" className="mt-2 flex items-center gap-2 text-sm text-surface-600 dark:text-surface-300">
                <div className="w-4 h-4 spinner" aria-hidden="true" /> 증빙서류를 불러오는 중…
            </div>
        );
    }
    return <DocumentViewer url={current.url} stopPropagation={stopPropagation} />;
}

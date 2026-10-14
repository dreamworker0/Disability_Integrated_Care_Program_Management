import { toast } from 'react-hot-toast';
import { withSentry, type SentryApi } from './sentryLazy';
import { isFirebaseTransportError } from './transientError';
import type { BrowserOptions } from '@sentry/react';

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN;

/**
 * Sentry 로 보내는 데이터 범위 — **비워 두면 안 된다.**
 * @sentry/react 11 부터 이 옵션을 비우면 사용자 정보(IP)·쿠키·HTTP 요청/응답 본문 등을 기본으로 수집한다
 * (v10 은 sendDefaultPii 를 비워 두면 수집하지 않았고, 이 코드는 그 기본값에 기대고 있었다). 이용자 개인정보를
 * 다루는 앱이라 공식 마이그레이션 가이드(v10-to-v11)의 "v10 기본 유지" 설정을 명시한다(2026-10-14).
 * 사용자 식별은 아래 setSentryUser 가 필요한 필드만 직접 넣는다. functions/src/utils/sentry.ts 와 같은 범위다.
 */
const PII_HEADER_DENY = ['forwarded', '-ip', 'remote-', 'via', '-user'];
export const SENTRY_DATA_COLLECTION: NonNullable<BrowserOptions['dataCollection']> = {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { deny: PII_HEADER_DENY }, response: { deny: PII_HEADER_DENY } },
    httpBodies: [],
    urlQueryParams: { deny: PII_HEADER_DENY },
    genAI: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    graphQL: { document: false, variables: false },
};

export function initSentry() {
    if (!SENTRY_DSN) return;

    withSentry(Sentry => {
    Sentry.init({
        dsn: SENTRY_DSN,
        environment: import.meta.env.MODE,
        dataCollection: SENTRY_DATA_COLLECTION,
        // 성능 트레이스 샘플링: 프로덕션 20%, 개발 0%. 에러 보고는 샘플링과 무관하게 전부 전송된다.
        // 100% 는 트레이스 쿼터·비용만 키우고 통계적으로 얻는 것이 없다. Web Vitals 도 트레이스에
        // 붙어 수집되므로 같은 비율로 표본이 된다(추세 파악에는 충분).
        tracesSampleRate: import.meta.env.PROD ? 0.2 : 0,
        // 브라우저 성능 및 라우팅 트레이싱 활성화
        integrations: [
            Sentry.browserTracingIntegration(),
        ],
        // 노이즈 에러 필터링
        ignoreErrors: [
            'ResizeObserver loop',
            'Non-Error promise rejection',
            'Network request failed',
            /is not a function or its return value is not iterable/,
            'Failed to get document because the client is offline',
            // NOTE: 여기에 있던 /FirebaseError.*unavailable/ 는 **한 번도 매칭된 적이 없다**.
            // FirebaseError 의 message 에는 code 가 들어가지 않는다(code='unavailable' 이어도
            // message 는 'Connection failed.'). ignoreErrors 는 message/`type: message` 만 보므로
            // 이 패턴으로는 영원히 못 거른다 → 아래 beforeSend 에서 code 로 판정한다.
            /is not a valid JavaScript MIME type/,
            // 배포 후 구버전 청크 로드 에러
            'ChunkLoadError',
            /Loading chunk .* failed/,
            /Failed to fetch dynamically imported module/,
            /Importing a module script failed/,
            // 브라우저/PWA 관련 무해한 에러
            'AbortError',
            /Object Not Found Matching Id/,
            // iOS 인앱 브라우저 IndexedDB 연결 끊김 (환경 제한, 앱 버그 아님)
            /Connection to Indexed Database server lost/,
            // Facebook 인앱 브라우저 WebView 내부 에러 (앱 버그 아님)
            /Java object is gone/,
            // Facebook iOS 인앱 브라우저 IndexedDB 에러 (WebView 환경 제한)
            /Object store cannot be found/,
            // Firebase Auth 내부 assertion (iOS Safari ITP 환경에서 redirect 인증 시 발생, 앱 버그 아님)
            /Pending promise was never set/,
            // Service Worker 로드 실패 (배포 후 캐시 불일치, iOS 네트워크 제한 등 환경 이슈)
            /Script .* load failed/,
            // Service Worker 업데이트 경합 에러 (배포 후 SW 교체 시 환경 이슈, 앱 버그 아님)
            /Failed to update a ServiceWorker/,
            // vite-plugin-pwa registerSW 내부에서 iOS Safari SW lifecycle 타이밍 이슈로 발생 (앱 버그 아님)
            /newestWorker is null/,
            // Facebook 인앱 브라우저 네이티브 브릿지 에러 (WebView 내부 이슈, 앱 버그 아님)
            /webkit\.messageHandlers/,
            // Facebook 인앱 브라우저 DOMException (WebView 호환성 이슈, 앱 버그 아님)
            /The object does not support the operation or argument/,
            // iOS Safari IndexedDB 삭제 에러 (사용자 데이터 삭제 또는 iOS 저장공간 자동 정리, 앱 버그 아님)
            /Database deleted by request of the user/,
            // Firestore IndexedDB 내부 캐시 손상 (Firebase SDK 버그, 앱 버그 아님)
            /INTERNAL ASSERTION FAILED/,
            /Unexpected state/,
            // IndexedDB 용량 초과 (사용자 기기 저장공간 부족, 앱 버그 아님)
            /QuotaExceededError/,
            /Encountered full disk/,
            /exceeded the quota/i,
            // 브라우저 비밀번호 관리자/확장이 크로스오리진 프레임 접근 시 발생 (앱 버그 아님)
            /Blocked a frame with origin/,
            // App Check reCAPTCHA Enterprise 타임아웃 (구형 브라우저·느린 네트워크 환경 이슈, 앱 버그 아님)
            /reCAPTCHA.*(Timeout|timeout)/,
            // Whale 브라우저 비밀번호 관리자가 DOM 스캔 중 SecurityError 발생 (브라우저 내부 동작, 앱 버그 아님)
            /hasPasswordField_/,
            // App Check / recaptcha 토큰 실패 에러 제외
            /AppCheck: .*/,
            /reCAPTCHA token is invalid/,
            // React Hydration 에러 제외 (사용자 환경의 번역기 플러그인 등으로 발생)
            /Hydration failed because the initial UI does not match what was rendered on the server/,
            /Text content does not match server-rendered HTML/,
            // Firestore 권한 부족 에러 (앱 내에서 catch 되어 정상 처리되는 케이스 억제)
            /Missing or insufficient permissions/,
            // 브라우저 확장 프로그램(번역기 등)의 중복 Custom Element 선언 에러 억제
            /has already been defined/,
            /A custom element with name 'mce-autosize-textarea' has already been defined/,
            // App Check 500 등 인프라 에러 억제
            /AppCheck.*500/,
            // 의도된 비즈니스 로직 에러 (글로벌 바운더리로 전파되는 노이즈 방지)
            // 구버전 클라이언트 캐시가 보내는 undefined 필드값 Firestore 저장 시도 에러 억제
            /Unsupported field value: undefined/,
        ],
        // 브라우저 확장 프로그램 에러 제외
        denyUrls: [
            /extensions\//i,
            /^chrome:\/\//i,
            /^chrome-extension:\/\//i,
            /^moz-extension:\/\//i,
        ],
        beforeSend(event, hint) {
            // 개발 환경에서는 전송하지 않음
            if (import.meta.env.DEV) return null;

            // Firestore 전송 계층 실패(unavailable "Connection failed." 등) 필터링.
            // 앱 버그가 아니라 사용자 네트워크 환경 문제이고, fetchMonthlyOrgData 등이
            // 이미 백오프 재시도로 복구를 시도한 뒤 남은 실패다.
            // 반드시 원본 예외의 code 로 판정한다 — FirebaseError 는 message 에 code 가 없고,
            // 생성자의 Error.captureStackTrace 때문에 stack 프레임도 0개라 아래 프레임
            // 필터에도 걸리지 않는다. (자세한 배경: src/lib/transientError.ts)
            if (isFirebaseTransportError(hint?.originalException)) return null;

            // Firebase SDK 번들 내부 에러 필터링 (Vite 빌드: firebase-{hash}.js)
            // 주의: FirebaseError 자체는 스택 프레임이 없어 여기 걸리지 않는다.
            // 이 필터가 잡는 건 SDK 안에서 터진 일반 예외(TypeError 등)다.
            const frames = event.exception?.values?.[0]?.stacktrace?.frames;
            if (frames?.some(f =>
                f.filename?.includes('/firebase-') ||
                f.filename?.includes('recaptcha')
            )) {
                return null;
            }

            // 모든 브라우저의 DOM NotFoundError (DOMException code 8) 필터링
            // React virtual DOM과 브라우저 내부 동작(확장 프로그램, 자동완성, 콘텐츠 차단 등)의
            // 충돌로 발생하는 환경적 노이즈 (앱 버그 아님)
            // - Chrome/Samsung: "The node to be removed is not a child of this node"
            // - Safari/iOS:     "The object can not be found here"
            const errorMsg = event.exception?.values?.[0]?.value || '';
            if (/removeChild|The node to be removed is not a child|The object can not be found here/i.test(errorMsg)) {
                return null;
            }

            return event;
        },
    });

    // 프로덕션에서 Web Vitals 수집
    if (import.meta.env.PROD) {
        reportWebVitals(Sentry);
    }
    });
}

/**
 * 인증된 사용자 정보를 Sentry 컨텍스트에 설정한다.
 * 에러 발생 시 어떤 사용자/역할/기관에서 발생했는지 추적할 수 있다.
 * @param {{ uid: string, email?: string, role?: string, organizationId?: string }} userInfo
 */
export function setSentryUser(userInfo: { uid: string; email?: string; role?: string; organizationId?: string } | null) {
    if (!SENTRY_DSN) return;
    withSentry(Sentry => {
        if (userInfo) {
            Sentry.setUser({
                id: userInfo.uid,
                email: userInfo.email || undefined,
            });
            Sentry.setTag('user.role', userInfo.role || 'unknown');
            if (userInfo.organizationId) {
                Sentry.setTag('organizationId', userInfo.organizationId);
            }
        } else {
            Sentry.setUser(null);
        }
    });
}

export function captureError(error: unknown, context: Record<string, unknown> = {}) {
    // logger.error를 거치면 내부의 captureException과 겹쳐 같은 에러가 Sentry에 2건 보고된다.
    // 여기서는 콘솔 출력 + 컨텍스트를 담은 단일 보고만 수행한다.
    console.error(error);
    if (SENTRY_DSN) {
        withSentry(Sentry => Sentry.captureException(error, { extra: context }));
    }
    toast.error('오류가 발생했습니다.');
}

/**
 * Web Vitals(LCP, FID, CLS, FCP, TTFB) 수집 → Sentry Custom Measurements
 */
function reportWebVitals(Sentry: SentryApi) {
    import('web-vitals').then(({ onCLS, onFCP, onLCP, onTTFB, onINP }) => {
        const sendToSentry = (metric: { name: string; value: number }) => {
            Sentry.setMeasurement(metric.name, metric.value, metric.name === 'CLS' ? '' : 'millisecond');
        };
        onCLS(sendToSentry);
        onFCP(sendToSentry);
        onLCP(sendToSentry);
        onTTFB(sendToSentry);
        onINP(sendToSentry);
    }).catch(() => {
        // web-vitals 로드 실패 시 무시
    });
}

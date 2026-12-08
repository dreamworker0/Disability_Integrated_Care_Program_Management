/**
 * Cloud Run invoker 바인딩 정책 — 어떤 함수가 **공개 호출 가능**해야 하는가.
 *
 * ## 왜 필요한가
 *
 * 2세대 Cloud Functions 는 Cloud Run 서비스로 배포된다. 브라우저에서 직접 부르는 함수
 * (callable, CORS 를 여는 HTTP)는 Cloud Run 쪽에 `allUsers` → `roles/run.invoker` 바인딩이
 * 있어야 한다. 없으면 Cloud Run 이 컨테이너에 닿기도 전에 403 을 돌려주고, 브라우저에는
 * **CORS 에러로 나타난다** — 원인과 증상이 어긋나므로 진단이 오래 걸린다. CLAUDE.md 에
 * "`--only functions` 배포 후에는 invoker 바인딩을 재확인할 것"이 적혀 있는 이유다.
 *
 * 지금까지 그 재확인은 **사람의 습관**이었다. 배포를 파이프라인이 맡으면 습관은 사라지므로
 * 확인도 함께 자동화해야 한다(ADR-0006 (5)).
 *
 * ## 왜 "전부 공개" 검사가 아닌가
 *
 * 반대 방향이 더 위험하다. 트리거·스케줄러는 **공개돼서는 안 된다.** 그래서 이 정책은
 * 양방향으로 본다:
 *
 * - 목록에 있는 함수에 바인딩이 **없으면** → 기능 장애(브라우저 CORS 에러)
 * - 목록에 없는 함수에 바인딩이 **있으면** → 의도치 않은 공개 노출
 *
 * ## 목록을 손으로 두는 이유
 *
 * 소스에서 추론만 하면 "새 callable 을 추가했는데 아무도 몰랐다"를 막을 수 없다. 그래서
 * 기대 목록을 명시적으로 두고, **소스와 어긋나면 테스트가 깨지게** 한다
 * (`check-agent-docs` 와 같은 방식). 새 callable 을 추가하면 이 목록도 함께 고쳐야 하고,
 * 그때 "이게 정말 공개돼야 하나"를 한 번 생각하게 된다.
 */

/** 브라우저에서 직접 호출하므로 `allUsers` invoker 바인딩이 있어야 하는 함수. */
export const PUBLIC_INVOKER_FUNCTIONS: readonly string[] = [
    // ── onCall (callable) — 인증·App Check 는 함수 안에서 검증한다 ──
    'approveOrganization',
    'askAI',
    'confirmPayment',
    'createOrder',
    'disableUser',
    'joinOrganization',
    'ocrDocument',
    'purgeOrganization',
    'reactivateUser',
    'refreshDashboardStats',
    'regenerateFeedbackDraft',
    'regenerateInviteCode',
    'restoreUser',
    'sendAdminNotice',
    'sendApprovalEmail',
    'sendBulkReminder',
    'sendFeedbackReply',
    'sendManualApprovalAlimtalk',
    'sendRejectionAlimtalk',
    'submitOrgApplication',
    'submitPublicFeedback',
    'withdrawOrganization',
    // ── onRequest — CORS 를 여는 HTTP 프록시. 인증은 verifyAuthToken 으로 함수 안에서 한다 ──
    'holidayProxy',
];

/** 공개 invoker 가 필요한 트리거 종류. 그 밖(스케줄러·Firestore·Auth 트리거)은 비공개여야 한다. */
const PUBLIC_TRIGGER_PRIMITIVES = new Set(['onCall', 'onRequest']);

/** firebase-functions 의 트리거 진입점들. 팩토리 함수와 구분하는 데 쓴다. */
const KNOWN_PRIMITIVES = new Set([
    'onCall',
    'onRequest',
    'onSchedule',
    'onDocumentCreated',
    'onDocumentUpdated',
    'onDocumentDeleted',
    'onDocumentWritten',
    'onObjectFinalized',
]);

export interface DerivedFunction {
    /** export 이름 (= 배포되는 함수 이름) */
    name: string;
    /** `export { x } from "./api/y"` 의 `api/y` */
    module: string;
    /** 해석된 트리거 종류. 해석하지 못하면 undefined */
    primitive?: string;
    /** 이 함수가 공개 invoker 를 필요로 하는가 */
    needsPublicInvoker: boolean;
}

/**
 * `functions/src/index.ts` 의 re-export 목록에서 각 함수의 트리거 종류를 알아낸다.
 *
 * `readModule` 로 소스를 읽어 오게 해서(파일 IO 를 주입) 순수 함수로 유지한다.
 *
 * 팩토리를 한 겹 따라간다 — `holidayProxy` 는 `createAuthenticatedProxy(...)` 로 정의되고
 * 그 팩토리가 내부에서 `onRequest` 를 돌려준다. 두 겹 이상 감싸면 `primitive` 가 undefined 로
 * 남고 호출자(드리프트 테스트)가 실패시킨다 — 조용히 "공개 아님"으로 처리하지 않는다.
 */
export function deriveFunctions(
    indexSource: string,
    readModule: (modulePath: string) => string
): DerivedFunction[] {
    const exportRe = /export \{ (\w+) \} from "\.\/([^"]+)"/g;
    const derived: DerivedFunction[] = [];

    for (const match of indexSource.matchAll(exportRe)) {
        const [, name, module] = match;

        let primitive: string | undefined;
        let source: string;
        try {
            source = readModule(module);
        } catch {
            derived.push({ name, module, needsPublicInvoker: false });
            continue;
        }

        // `export const name = something(` 에서 something 을 뽑는다
        const defRe = new RegExp(`export const ${name}\\s*(?::[^=]+)?=\\s*([A-Za-z0-9_.]+)\\s*\\(`);
        const called = defRe.exec(source)?.[1];

        if (called && KNOWN_PRIMITIVES.has(called)) {
            primitive = called;
        } else if (called) {
            // 팩토리를 한 겹 따라간다: 같은 트리에서 `export function <called>` 를 찾아 본문의 primitive 를 본다
            primitive = resolveFactoryPrimitive(called, readModule);
        } else {
            // 정규식이 `= xxx(` 를 못 찾는 경우 — 1세대(v1) 함수의 줄바꿈 체이닝이 여기 걸린다.
            // 예: `export const legacyAuth = functions\n  .region(...)\n  .auth.user()\n  .onDelete(...)`
            primitive = resolveV1Primitive(name, source);
        }

        derived.push({
            name,
            module,
            primitive,
            needsPublicInvoker: primitive !== undefined && PUBLIC_TRIGGER_PRIMITIVES.has(primitive),
        });
    }

    return derived;
}

/**
 * 1세대(`firebase-functions/v1`) 함수를 알아본다.
 *
 * 1세대는 **Cloud Run 서비스가 아니다** — Cloud Functions gen1 로 배포되고 IAM 모델도 다르다.
 * 따라서 invoker 바인딩 검사 대상이 아니고, `needsPublicInvoker` 는 false 가 맞다.
 *
 * 단 v1 **HTTP** 함수(`functions.https.*`)는 얘기가 다르므로 해석하지 않은 채로 남긴다 —
 * 그러면 드리프트 테스트가 깨지고 사람이 판단하게 된다. 조용히 "비공개"로 넘기지 않는 것이
 * 이 파일의 원칙이다. (2026-12-08 이후 이 저장소에는 v1 함수가 없다 — 1세대는 nodejs24 를 지원하지 않는다)
 */
function resolveV1Primitive(exportName: string, source: string): string | undefined {
    if (!/from ['"]firebase-functions\/v1['"]/.test(source)) return undefined;

    const chain = new RegExp(`export const ${exportName}\\s*=\\s*functions\\b([\\s\\S]{0,400})`).exec(source)?.[1];
    if (chain === undefined) return undefined;
    if (/\.https\./.test(chain)) return undefined; // 사람이 판단해야 한다

    return 'v1';
}

/** 팩토리 함수 본문에서 트리거 primitive 를 찾는다. 알려진 팩토리 위치만 뒤진다. */
function resolveFactoryPrimitive(
    factoryName: string,
    readModule: (modulePath: string) => string
): string | undefined {
    for (const candidate of [`utils/${factoryName}`, `api/${factoryName}`]) {
        let source: string;
        try {
            source = readModule(candidate);
        } catch {
            continue;
        }
        const bodyRe = new RegExp(`export function ${factoryName}[\\s\\S]{0,600}?\\breturn\\s+(\\w+)\\s*\\(`);
        const returned = bodyRe.exec(source)?.[1];
        if (returned && KNOWN_PRIMITIVES.has(returned)) return returned;
    }
    return undefined;
}

/**
 * 기대 목록(`PUBLIC_INVOKER_FUNCTIONS`)이 소스에서 유도한 결과와 일치하는지 본다.
 * 어긋난 항목을 사람이 읽을 문장으로 돌려준다. **빈 배열이면 일치**.
 */
export function policyDriftProblems(derived: DerivedFunction[]): string[] {
    const problems: string[] = [];
    const expected = new Set(PUBLIC_INVOKER_FUNCTIONS);

    for (const fn of derived) {
        if (fn.primitive === undefined) {
            problems.push(
                `${fn.name} (${fn.module}): 트리거 종류를 알아내지 못했다 — 정의 형태가 바뀌었는지 확인할 것. ` +
                    `조용히 "비공개"로 처리하지 않기 위해 실패시킨다`
            );
            continue;
        }
        const listed = expected.has(fn.name);
        if (fn.needsPublicInvoker && !listed) {
            problems.push(
                `${fn.name}: ${fn.primitive} 이므로 공개 invoker 가 필요한데 PUBLIC_INVOKER_FUNCTIONS 에 없다 ` +
                    `— 정말 공개돼야 하는지 판단한 뒤 목록에 추가할 것`
            );
        }
        if (!fn.needsPublicInvoker && listed) {
            problems.push(
                `${fn.name}: ${fn.primitive} 이므로 공개되면 안 되는데 PUBLIC_INVOKER_FUNCTIONS 에 있다`
            );
        }
    }

    const derivedNames = new Set(derived.map(f => f.name));
    for (const name of expected) {
        if (!derivedNames.has(name)) {
            problems.push(`${name}: PUBLIC_INVOKER_FUNCTIONS 에 있으나 index.ts 에서 export 되지 않는다`);
        }
    }

    return problems;
}

/**
 * Cloud Run 서비스 이름 → 함수 이름 대응.
 *
 * Cloud Run 서비스 이름은 소문자만 허용되므로, Firebase 는 camelCase 함수 이름을 전부
 * 소문자로 낮춰 서비스를 만든다(`ocrDocument` → `ocrdocument`). 그래서 비교는 소문자 기준으로 한다.
 */
export function functionNameForService(serviceName: string, knownFunctions: readonly string[]): string | undefined {
    return knownFunctions.find(fn => fn.toLowerCase() === serviceName.toLowerCase());
}

export interface ServiceBinding {
    /** Cloud Run 서비스 이름 */
    service: string;
    /** 이 서비스에 allUsers → roles/run.invoker 바인딩이 있는가 */
    publicInvoker: boolean;
}

/**
 * 실제 Cloud Run 바인딩을 정책과 대조한다. **빈 배열이면 통과**.
 *
 * `allKnownFunctions` 는 index.ts 에서 유도한 전체 함수 이름 — 배포되지 않은(또는 이 저장소와
 * 무관한) Cloud Run 서비스를 정책 위반으로 오판하지 않기 위해 필요하다.
 */
export function invokerBindingProblems(
    bindings: readonly ServiceBinding[],
    allKnownFunctions: readonly string[]
): string[] {
    const problems: string[] = [];
    const shouldBePublic = new Set(PUBLIC_INVOKER_FUNCTIONS);
    const seen = new Set<string>();

    for (const binding of bindings) {
        const fnName = functionNameForService(binding.service, allKnownFunctions);
        if (fnName === undefined) continue; // 이 저장소가 배포한 함수가 아니다 — 판단하지 않는다
        seen.add(fnName);

        if (shouldBePublic.has(fnName) && !binding.publicInvoker) {
            problems.push(
                `${fnName}: allUsers → roles/run.invoker 바인딩이 없다 ` +
                    `— 브라우저에서 CORS 에러로 나타난다(Cloud Run 이 403 을 먼저 돌려준다)`
            );
        }
        if (!shouldBePublic.has(fnName) && binding.publicInvoker) {
            problems.push(
                `${fnName}: 공개 대상이 아닌데 allUsers → roles/run.invoker 바인딩이 있다 — 의도치 않은 공개 노출`
            );
        }
    }

    for (const name of shouldBePublic) {
        if (!seen.has(name)) {
            problems.push(
                `${name}: 공개 대상인데 Cloud Run 서비스를 찾지 못했다 — 배포되지 않았거나 리전이 다른지 확인할 것`
            );
        }
    }

    return problems;
}

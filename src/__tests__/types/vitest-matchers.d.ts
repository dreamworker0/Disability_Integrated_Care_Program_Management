// 전역 등록된 커스텀 매처의 타입을 vitest 의 expect 에 붙인다.
//
// setup.ts 가 '@testing-library/jest-dom' 과 'jest-axe/extend-expect' 를 import 해
// 런타임에는 매처가 등록되지만, 타입은 별도 선언이 필요하다. jest-dom 은 vitest 전용
// 선언(`/vitest`)을 함께 배포하므로 그것을 쓰고, jest-axe 는 아래에서 직접 붙인다.
//
// 이 파일은 top-level import 가 있어 **모듈**이다 — `declare module 'vitest'` 가
// 기존 타입을 대체하지 않고 확장(augmentation)되도록 하는 조건이다.
import '@testing-library/jest-dom/vitest';
import 'vitest';

declare module 'vitest' {
    interface Assertion {
        /** jest-axe: axe(container) 결과에 접근성 위반이 없어야 한다. */
        toHaveNoViolations(): void;
    }
    interface AsymmetricMatchersContaining {
        toHaveNoViolations(): void;
    }
}

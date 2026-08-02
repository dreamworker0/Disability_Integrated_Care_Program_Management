// jest-axe(10.x)는 타입 선언을 싣지 않는다. @types/jest-axe 는 jest 전제라 vitest 에서
// 매처 타입이 맞지 않으므로, scripts/types/madge.d.ts 와 같은 방식으로 실제 사용하는
// 표면만 직접 선언한다 — `any` 로 덮지 않기 위해 axe-core 가 제공하는 타입을 재사용한다.
//
// 이 파일은 **스크립트(모듈 아님)** 여야 한다. top-level import/export 를 넣으면
// `declare module 'jest-axe'` 가 "모듈 확장"으로 해석되고, 타입 없는 JS 모듈은
// 확장할 수 없어 TS2665 가 난다. 그래서 inline import 타입 문법을 쓴다.
// vitest 매처 확장은 모듈 파일이어야 하므로 vitest-matchers.d.ts 로 분리했다.

declare module 'jest-axe' {
    /** 접근성 검사 실행 — 반환값을 `toHaveNoViolations()` 로 검증한다. */
    function axe(
        context: import('axe-core').ElementContext,
        options?: import('axe-core').RunOptions
    ): Promise<import('axe-core').AxeResults>;

    /** 기본 옵션을 고정한 axe 를 만든다(현재 미사용, 표면 보존용). */
    function configureAxe(options?: import('axe-core').RunOptions): typeof axe;

    /** expect.extend 에 넘기는 매처 구현체. setup 에서는 extend-expect 가 대신 등록한다. */
    const toHaveNoViolations: {
        toHaveNoViolations(results: import('axe-core').AxeResults): {
            pass: boolean;
            message(): string;
        };
    };
}

/** 부수효과 전용 진입점 — src/__tests__/setup.ts 에서 import 해 매처를 전역 등록한다. */
declare module 'jest-axe/extend-expect';

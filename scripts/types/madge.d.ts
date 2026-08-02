/**
 * madge 는 타입 선언을 제공하지 않고 @types/madge 도 없다.
 * check-circular-deps.ts 가 실제로 쓰는 표면(호출 1개 + circular() 1개)만 최소로 선언한다.
 * 여기 없는 API 를 쓰게 되면 그때 이 파일에 추가한다 — 통째로 any 로 열어두지 않는다.
 */
declare module 'madge' {
    interface MadgeOptions {
        fileExtensions?: string[];
        tsConfig?: string;
        excludeRegExp?: RegExp[];
        detectiveOptions?: Record<string, unknown>;
        baseDir?: string;
    }

    interface MadgeInstance {
        /** 순환 의존성 목록 — 각 항목이 하나의 순환 경로(파일 경로 배열) */
        circular(): string[][];
        /** 의존성 그래프 (파일 → 의존 파일 목록) */
        obj(): Record<string, string[]>;
    }

    function madge(path: string | string[], options?: MadgeOptions): Promise<MadgeInstance>;

    export default madge;
}

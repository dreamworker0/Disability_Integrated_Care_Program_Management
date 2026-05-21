---
name: resolve-vite-cjs-build-error
description: Vite 빌드 시 CommonJS 모듈에서 발생하는 "is not exported" 에러를 설정과 코드 레벨에서 우회하고, 이 과정에서 발생하는 TypeScript TS2578 오류(pre-commit 실패)를 방지하는 패턴 가이드
---

# Vite Rollup CJS 모듈 호환성 빌드 에러 해결 패턴

React + Vite + TypeScript 스택에서 `react-window`, `react-virtualized-auto-sizer`와 같은 **오래된 CommonJS(CJS) 기반 서드파티 라이브러리**를 임포트할 때, 개발 서버에서는 정상 동작하지만 프로덕션 빌드(`npm run build`) 시 Rollup 정적 분석기가 모듈을 제대로 해석하지 못해 아래와 같은 에러가 발생하는 경우가 있습니다.

**대표적인 에러 메시지:**
> `"default" is not exported by "node_modules/..."`
> `"FixedSizeList" is not exported by "node_modules/..."`

이 스킬은 이러한 빌드 에러를 완벽하게 회피하고, 이 과정에서 CI/CD 파이프라인(특히 Git push 전의 pre-commit 훅)이 막히는 것을 방지하기 위한 가이드입니다.

---

## 1. Vite 설정 파일 수정 (vite.config.ts / js)

Vite가 빌드 단계에서 해당 패키지를 강제로 CommonJS 변환 타겟으로 인식하고 의존성을 최적화하도록 `optimizeDeps`와 `build.commonjsOptions`를 추가합니다.

```javascript
// vite.config.js 또는 vite.config.ts
export default defineConfig({
  // ... plugins 등 기존 설정 ...
  optimizeDeps: {
    include: ['react-window', 'react-virtualized-auto-sizer'], // 에러가 나는 패키지 명시
  },
  build: {
    commonjsOptions: {
      // Rollup이 CJS로 해석할 패키지를 정규식으로 포함
      include: [/react-window/, /react-virtualized-auto-sizer/, /node_modules/],
    },
    // ... 기존 빌드 옵션 ...
  }
})
```

---

## 2. 코드 레벨에서의 정적 분석 우회 패턴 (Bracket Notation)

때때로 Vite 설정만으로는 Rollup의 엄격한 Named Export 정적 분석을 피할 수 없는 경우가 있습니다.
이때는 기존의 점 표기법(`.default` 또는 `.FixedSizeList`) 대신 **대괄호 표기법(`['default']`)을 사용하여 Rollup 파서가 속성 접근을 정적으로 추적하지 못하게 우회**해야 합니다.

### ❌ 잘못된 방식 (Rollup 빌드 에러 발생)
```typescript
import * as ReactWindowModule from 'react-window';
// 점 표기법을 사용하면 Rollup 파서가 빌드 타임에 에러를 발생시킵니다.
const List = (ReactWindowModule as any).FixedSizeList || (ReactWindowModule as any).default?.FixedSizeList;

import * as AutoSizerModule from 'react-virtualized-auto-sizer';
const AutoSizer = (AutoSizerModule as any).default || AutoSizerModule;
```

### ✅ 올바른 우회 방식 (Bracket Notation)
```typescript
import * as ReactWindowModule from 'react-window';
// 대괄호 표기법을 사용하여 Rollup 정적 분석을 우회합니다.
const List = (ReactWindowModule as any)['FixedSizeList'] || (ReactWindowModule as any)['default']?.['FixedSizeList'];

import * as AutoSizerModule from 'react-virtualized-auto-sizer';
const AutoSizer = (AutoSizerModule as any)['default'] || AutoSizerModule;
```

---

## 3. 🚨 매우 주의할 점: 불필요해진 `@ts-expect-error` 제거

위 2번의 올바른 방식으로 코드를 수정하면, TypeScript 컴파일러 입장에서도 `any` 타입을 통해 동적 속성에 접근하므로 **타입 에러가 전혀 발생하지 않게 됩니다.** 

만약 기존에 아래와 같이 에러를 무시하기 위해 달아둔 주석이 남아있다면,

```typescript
// @ts-expect-error Vite CJS fallback
import * as ReactWindowModule from 'react-window';
const List = (ReactWindowModule as any)['FixedSizeList'] ...
```

TypeScript는 **"더 이상 에러가 나지 않는데 왜 에러 무시 주석을 썼는가?"** 라며 `TS2578: Unused '@ts-expect-error' directive.` 에러를 발생시킵니다.

이 TS2578 에러는 **프로젝트의 pre-commit 훅 (Husky, lint-staged, tsc --noEmit)을 강제로 실패하게 만들어 `git push`를 원천 차단**해버립니다.

### 해결 방법
문제를 우회한 코드 위에는 **반드시 기존의 `// @ts-expect-error` 주석을 삭제**해야 성공적으로 커밋 및 푸시가 가능합니다.

---

## 요약 프로세스 (Troubleshooting Flow)

1. 빌드 중 `"is not exported"` 에러 발생 확인
2. `vite.config.js`에 `optimizeDeps` / `commonjsOptions` 추가
3. 에러가 발생한 컴포넌트 파일에서 `import * as Module`로 가져온 뒤 `['문자열']` 대괄호 표기법으로 할당 변경
4. 기존에 있던 `// @ts-expect-error` 주석 삭제
5. `npm run build` 및 `npm run type-check` 로 로컬 검증
6. `git add`, `git commit`, `git push` 실행

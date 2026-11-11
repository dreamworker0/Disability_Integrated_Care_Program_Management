// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from "eslint-plugin-storybook";

import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([globalIgnores([
  'dist', 'coverage', 'ios', 'android', 'public', 'scripts/print-css-repro',
  // Claude Code 에이전트 격리 작업용 worktree(저장소 사본) — vitest.config.js 의 exclude 와 같은 이유
  '.claude/worktrees',
  // functions/ 는 소스만 린트한다 — lib/ 는 tsc 산출물, faqData.ts 는 prebuild 가
  // src/lib/faqData.ts 에서 복사해 넣는 생성물이라 원본 쪽에서 이미 린트된다.
  'functions/lib', 'functions/node_modules', 'functions/src/utils/faqData.ts', 'functions/src/lib/faqData.ts',
]), {
  files: ['**/*.{js,jsx}'],
  extends: [
    js.configs.recommended,
    reactHooks.configs.flat.recommended,
    reactRefresh.configs.vite,
    jsxA11y.flatConfigs.recommended,
  ],
  languageOptions: {
    ecmaVersion: 2020,
    globals: globals.browser,
    parserOptions: {
      ecmaVersion: 'latest',
      ecmaFeatures: { jsx: true },
      sourceType: 'module',
    },
  },
  rules: {
    'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
    'no-restricted-globals': ['error',
      { name: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { name: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
      { name: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
    ],
    'no-restricted-properties': ['error',
      { object: 'window', property: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { object: 'window', property: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
      { object: 'window', property: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
      { object: 'globalThis', property: 'confirm', message: 'globalThis.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { object: 'globalThis', property: 'alert', message: 'globalThis.alert 금지 → useToast() 훅을 사용하세요.' },
      { object: 'globalThis', property: 'prompt', message: 'globalThis.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
    ],
  },
}, {
  files: ['**/*.{ts,tsx}'],
  extends: [
    js.configs.recommended,
    ...tseslint.configs.recommended,
    reactHooks.configs.flat.recommended,
    reactRefresh.configs.vite,
    jsxA11y.flatConfigs.recommended,
  ],
  languageOptions: {
    ecmaVersion: 2020,
    globals: globals.browser,
    parser: tseslint.parser,
    parserOptions: {
      ecmaVersion: 'latest',
      ecmaFeatures: { jsx: true },
      sourceType: 'module',
    },
  },
  rules: {
    // 2026-10 warn → error 승격: 레포 전체 경고 0건을 확인하고 올렸다. 로컬 게이트는 이미
    // --max-warnings=0 이었지만 CI 의 `npm run lint` 는 경고를 통과시켰다(--no-verify·웹 편집 경로).
    '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    '@typescript-eslint/no-explicit-any': 'error',
    '@typescript-eslint/no-empty-object-type': 'off',
    'no-unused-vars': 'off',
    'no-restricted-globals': ['error',
      { name: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { name: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
      { name: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
    ],
    'no-restricted-properties': ['error',
      { object: 'window', property: 'confirm', message: 'window.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { object: 'window', property: 'alert', message: 'window.alert 금지 → useToast() 훅을 사용하세요.' },
      { object: 'window', property: 'prompt', message: 'window.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
      { object: 'globalThis', property: 'confirm', message: 'globalThis.confirm 금지 → useConfirm() 훅을 사용하세요.' },
      { object: 'globalThis', property: 'alert', message: 'globalThis.alert 금지 → useToast() 훅을 사용하세요.' },
      { object: 'globalThis', property: 'prompt', message: 'globalThis.prompt 금지 → useConfirm() 또는 커스텀 입력 UI를 사용하세요.' },
    ],
    'no-restricted-imports': ['error', {
      paths: [
        {
          name: 'firebase',
          message: 'firebase 루트 import 금지 → firebase/app, firebase/firestore, firebase/auth 등 sub-path 를 사용하세요. 트리쉐이킹 손실 방지.',
        },
        {
          // do-not-reintroduce R17 — <Toaster /> 가 마운트된 적이 없어 이 라이브러리의 알림은 화면에 나오지 않았다.
          name: 'react-hot-toast',
          message: 'react-hot-toast 금지 → 컴포넌트·훅은 useToast(), React 트리 밖은 src/lib/toast.ts 의 toast 를 사용하세요.',
        },
      ],
    }],
    'jsx-a11y/click-events-have-key-events': 'error',
    'jsx-a11y/no-static-element-interactions': 'error',
    'jsx-a11y/no-noninteractive-element-interactions': 'off',
    // 2026-09 a11y 기본 정비: label 은 htmlFor(+id) 또는 컨트롤을 감싸는 방식 중 하나로 반드시 연결한다.
    // 커스텀 입력 컴포넌트(내부에서 <input>/<button> 을 렌더)는 controlComponents 로 컨트롤로 인정한다.
    'jsx-a11y/label-has-associated-control': ['error', {
      assert: 'either',
      depth: 3,
      controlComponents: ['SearchableSelect', 'SearchableOrgSelect'],
    }],
    'jsx-a11y/no-autofocus': 'off',
    'jsx-a11y/aria-role': 'off',
    'jsx-a11y/interactive-supports-focus': 'error',
    'react-hooks/refs': 'off',
    'react-hooks/immutability': 'off',
    'react-hooks/set-state-in-effect': 'off',
  },
}, {
  // Cloud Functions — Node 서버 코드. 위 **/*.{ts,tsx} 블록이 기본으로 적용되고,
  // 여기서 브라우저 전용 규칙만 되돌린다 (useConfirm/useToast 대안은 서버에 없다).
  files: ['functions/**/*.ts'],
  languageOptions: {
    globals: globals.node,
  },
  rules: {
    'no-restricted-globals': 'off',
    'no-restricted-properties': 'off',
    'react-refresh/only-export-components': 'off',
  },
}, {
  files: ['scripts/**/*.js', '*.config.js', '*.config.ts'],
  languageOptions: {
    globals: globals.node,
  },
}, {
  files: ['**/*.test.{js,jsx,ts,tsx}', '**/__tests__/**/*.{js,jsx,ts,tsx}'],
  languageOptions: {
    globals: {
      vi: 'readonly',
      describe: 'readonly',
      it: 'readonly',
      expect: 'readonly',
      beforeEach: 'readonly',
      afterEach: 'readonly',
      beforeAll: 'readonly',
      afterAll: 'readonly',
    },
  },
  rules: {
    // 테스트 모킹(부분 픽스처·모듈 패스스루)에는 any 가 불가피하고 안전성 이득이 없어 허용.
    '@typescript-eslint/no-explicit-any': 'off',
  },
}, ...storybook.configs["flat/recommended"]])

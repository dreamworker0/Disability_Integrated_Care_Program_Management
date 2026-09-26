---
description: 장애인 통합돌봄 프로그램 관리 앱 접근성(Accessibility) 가이드. 장애인 서비스 앱인 만큼 WCAG 2.1 AA 수준의 접근성을 유지한다.
---

# ♿ 접근성 (Accessibility) 가이드

이 문서는 **장애인 통합돌봄 프로그램 관리 앱**의 웹 접근성 규칙이다.
장애인 서비스를 위한 앱이므로 접근성은 선택이 아닌 **필수**다.

---

## 1. 인터랙티브 요소 필수 속성

### 1.1 버튼
```tsx
// ✅ 텍스트가 있는 버튼 — aria-label 불필요
<button className="btn-primary">저장</button>

// ✅ 아이콘만 있는 버튼 — aria-label 필수
<button className="btn-icon btn-ghost" aria-label="메뉴 열기">
  <Menu className="w-5 h-5" />
</button>

// ❌ 아이콘 버튼에 aria-label 누락
<button className="btn-icon"><X className="w-5 h-5" /></button>
```

### 1.2 링크
```tsx
// ✅ 텍스트가 있는 링크
<a href="/settings">설정으로 이동</a>

// ✅ 아이콘 링크 — aria-label 필수
<a href="/notifications" aria-label="알림 목록">
  <Bell className="w-5 h-5" />
</a>
```

### 1.3 폼 요소
```tsx
// ✅ label과 연결
<label htmlFor="beneficiary-name">수급자 이름</label>
<input id="beneficiary-name" type="text" className="input" />

// ✅ label이 시각적으로 불필요한 경우 — aria-label 사용
<input type="search" aria-label="수급자 검색" className="input" />

// ❌ label 없이 input만 배치
<input type="text" className="input" />
```

---

## 2. 시맨틱 HTML

### 2.1 랜드마크
```tsx
<header>  {/* 상단 헤더 */}
<nav>     {/* 사이드바, 탭 바 */}
<main>    {/* 메인 콘텐츠 */}
<aside>   {/* 사이드 패널 */}
<footer>  {/* 하단 */}
```

### 2.2 헤딩 계층
- 페이지당 `<h1>` **1개**만 사용
- `<h1>` → `<h2>` → `<h3>` 순서 유지 (레벨 건너뛰기 금지)

### 2.3 리스트
- 반복되는 항목은 `<ul>` / `<ol>` + `<li>`로 구성
- 수급자 목록, 활동 기록 목록 등

---

## 3. 키보드 접근성

### 3.1 포커스 관리
```tsx
// ✅ 모달 열릴 때 포커스 이동
useEffect(() => {
  if (isOpen) {
    const firstInput = modalRef.current?.querySelector('input, button');
    (firstInput as HTMLElement)?.focus();
  }
}, [isOpen]);

// ✅ 모달 닫힐 때 트리거 버튼으로 포커스 복귀
```

### 3.2 포커스 트랩
- 모달, 드로어 열린 상태에서 Tab 키가 모달 외부로 나가지 않도록
- **직접 구현하지 말고 공통 훅을 쓴다**: `ModalShell`(내장) 또는 `useDialogA11y`(`src/hooks/useDialogA11y.ts`) —
  열 때 포커스 이동, Tab/Shift+Tab 순환, 닫을 때 트리거로 포커스 복귀, Esc 닫기(`closeOnEsc`, 기본 on)를 한 번에 처리한다.
  중첩 모달은 가장 위 모달만 Tab·Esc 를 처리한다. 입력 유실 위험이 있는 폼 모달은 `closeOnEsc: false`.
- 모달 카드에는 `role="dialog"` + `aria-modal="true"` + `aria-labelledby={제목 id}`(`useId()`) + `tabIndex={-1}`

### 3.3 커스텀 컴포넌트
```tsx
// ✅ 클릭 가능한 div — role + tabIndex + onKeyDown
<div
  role="button"
  tabIndex={0}
  onClick={handleClick}
  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleClick(); }}
  aria-label="수급자 선택"
>
  ...
</div>

// ❌ onClick만 있는 div
<div onClick={handleClick}>...</div>
```

### 3.4 건너뛰기 링크 · 움직임 줄이기 · 화면 방향
- 로그인 후 레이아웃(Admin/Employee/SuperAdmin)은 첫 포커스 요소로 **"본문 바로가기"** 링크를 두고
  `<main id="main-content" tabIndex={-1}>` 로 이동한다(평소엔 `sr-only`, 포커스 시 표시).
- `index.css` 의 `@media (prefers-reduced-motion: reduce)` 가 애니메이션·전환을 사실상 끈다 — 새 애니메이션도 자동 적용된다.
- 화면 방향을 잠그지 않는다(WCAG 1.3.4) — `manifest.json` 의 `orientation` 고정과 `screen.orientation.lock` 훅은 2026-09 제거됐다.


---

## 4. 색상 & 대비

### 4.1 최소 대비비
- **텍스트**: 4.5:1 (WCAG AA)
- **큰 텍스트** (18px+ 또는 14px+ 굵게): 3:1
- **UI 컴포넌트** (보더, 아이콘): 3:1

### 4.1.1 프로젝트 토큰 대비 (라이트 모드, 흰 배경 기준)
| 토큰 | 흰 배경 | surface-50 | 용도 |
|------|--------|-----------|------|
| `surface-500` (라이트 전용 `#736A84`) | 5.09 | 4.86 | 보조 텍스트 ✅ |
| `surface-400` (`#A79EB8`) | 2.55 | 2.44 | ❌ 텍스트 금지 (라이트 모드) |
| `surface-300` (`#D2CCDF`) | 1.56 | 1.49 | ❌ 텍스트 금지 (라이트 모드) |

다크 모드 페어링(`dark:text-surface-400`, surface-800 위 5.63)은 그대로다. 자세한 배경은 [design-system](design-system.md) §1.

### 4.2 색상만으로 정보 전달 금지
```tsx
// ✅ 색상 + 텍스트/아이콘으로 상태 표시
<span className="badge-success">✅ 승인</span>
<span className="badge-danger">❌ 반려</span>

// ❌ 색상만으로 상태 구분
<span className="text-green-600">●</span>
<span className="text-red-600">●</span>
```

---

## 5. 린트가 잡아주는 것 vs 직접 확인해야 하는 것

`eslint.config.js`에 **`jsx-a11y` flat recommended 프리셋이 활성**되어 있다 (`jsxA11y.flatConfigs.recommended` — js/jsx·ts/tsx 블록 모두). 단, 일부 규칙은 프로젝트 사정으로 조정되어 있으므로 "린트 통과 = 접근성 OK"가 아니다.

**린트가 자동으로 잡는 것** (recommended 프리셋 — `alt-text`, `anchor-is-valid`, `aria-props`, `role-has-required-aria-props` 등):
- 잘못된 `aria-*` 속성명·값, 이미지 `alt` 누락, 무효한 anchor 등

**에러로 켠 것** (2026-09 a11y 기본 정비):
- `jsx-a11y/label-has-associated-control` — `assert: 'either'`(htmlFor 또는 감싸기), 커스텀 컨트롤 `SearchableSelect`·`SearchableOrgSelect` 인정.
  id 는 `useId()` 로 만든다. 여러 컨트롤을 묶는 제목은 `<label>` 대신 `<p>`/`<span>` + `role="group"` 을 쓴다.
- `jsx-a11y/interactive-supports-focus`

**경고(warn)로 완화된 것** — `--max-warnings=0` 이라 실질적으로 막히지만, 규칙 자체는 warn 이다:
- `jsx-a11y/click-events-have-key-events` — 클릭 가능한 요소의 키보드 핸들러 누락
- `jsx-a11y/no-static-element-interactions` — `<div onClick>` 같은 비시맨틱 인터랙션

**꺼져 있어(off) 반드시 직접 확인해야 하는 것**:
- `jsx-a11y/aria-role`, `jsx-a11y/no-autofocus`, `jsx-a11y/no-noninteractive-element-interactions`
- label 규칙은 `<label>` 쪽만 검사한다 — **label 이 아예 없는 input** 은 잡지 못하므로 `aria-label` 여부는 수동 확인 (§1.3)

**자동 검사(E2E)**: `e2e/axe.spec.ts` 가 랜딩·로그인 화면에 axe-core(WCAG 2.1 A/AA)를 돌려 serious/critical 위반이 있으면 실패한다.

**린트로는 아예 검출 불가 — 항상 수동 확인**:
- 아이콘 전용 버튼의 `aria-label` (버튼에 자식이 있으면 린트는 통과함 — §1.1)
- 포커스 트랩·포커스 이동 (§3), 색상 대비비 (§4.1), 색상 단독 정보 전달 (§4.2), 헤딩 계층 (§2.2)

---

## 6. 에이전트 체크리스트

새 컴포넌트를 만들거나 UI를 수정할 때 (인터랙티브 요소의 접근성 속성은 [.agent/agents.md **D17**](../agents.md) 위반 사항):

- [ ] 아이콘 버튼에 `aria-label` 있는가?
- [ ] 폼 요소에 `label` 또는 `aria-label` 있는가?
- [ ] 클릭 가능한 `<div>`에 `role="button"` + `tabIndex={0}` + 키보드 핸들러 있는가?
- [ ] 모달에 포커스 트랩 있는가?
- [ ] 색상만으로 정보를 전달하고 있지 않은가?
- [ ] 헤딩 계층이 올바른가?

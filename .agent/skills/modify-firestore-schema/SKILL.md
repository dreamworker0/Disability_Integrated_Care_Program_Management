---
name: modify-firestore-schema
description: 기존 Firestore 컬렉션에 새 필드를 추가하거나 데이터 구조를 변경할 때의 타입 수정 및 CRUD 함수 반영 패턴 가이드
---

# Firestore 스키마 변경 및 CRUD 함수 연동 스킬

Firestore의 데이터 모델에 변화(필드 추가 등)가 발생했을 때, 프론트엔드의 `types` 정의부터 실제 `lib/firestore` 디렉터리의 접근 로직까지 누락 없이 반영하기 위한 스킬입니다.

## 1. 타입 정의 수정 (`src/types/`)

기존 컬렉션의 데이터 모델 인터페이스를 수정합니다.
> **핵심 원칙**: 이전에 생성된 구형 문서들에는 새 필드가 존재하지 않으므로, 새 필드는 **반드시 선택적(Optional `?`)**으로 선언하여 TypeScript 에러와 런타임 크래시를 방지합니다.

```typescript
// 예: src/types/organization.ts
export interface Organization extends FirestoreDoc {
    name: string;
    // 새로 추가된 필드 (선택적)
    message?: string;
    isActive?: boolean;
}
```

## 2. Firestore CRUD 함수 적용 (`src/lib/firestore/`)

### 파일 모듈 구조
`src/lib/firestore/` 폴더 내 도메인별 파일(`activityPlans.ts`, `users.ts` 등)에 데이터 접근 로직이 존재합니다. 새 필드를 저장, 수정, 조회하기 위해 로직을 갱신합니다. 
새로 함수를 만들었다면 반드시 `src/lib/firestore/index.ts` 파일에서 re-export 해야 컴포넌트가 접근할 수 있습니다.

```typescript
// 예: src/lib/firestore/organizations.ts

export const createOrganization = async (data: Record<string, unknown>) => {
    // 새 필드를 반영할 땐 서버 시간 동기화를 잊지 마세요.
    const docRef = await addDoc(collection(db, 'organizations'), {
        ...data,
        createdAt: serverTimestamp(),
    });
    return docRef.id;
};

// ...
```

## 3. UI 적용 및 하위 호환성 렌더링

UI에서 새로 추가된 필드를 그릴 때, 해당 값이 없는 기존 데이터를 위한 방어 코드를 작성합니다.

```tsx
{/* 옵셔널 체이닝 및 조건부 렌더링 활용 */}
{item.message && (
    <div className="mt-2 text-sm text-surface-700 dark:text-surface-300">
        📝 메모: {item.message}
    </div>
)}

{/* boolean 타입일 경우 명시적 체크 (undefined 대비) */}
<span className={`badge ${item.isActive === false ? 'bg-red-500' : 'bg-green-500'}`}>
    상태
</span>
```

## 4. 최종 체크리스트

1. [ ] `src/types/` 하위의 인터페이스에 `?`를 붙여 필드를 추가했는가?
2. [ ] `src/lib/firestore/` 에 해당 필드를 읽고 쓰는 로직이 제대로 포함되었는가? (신규 함수의 경우 `index.ts`에 re-export 했는가?)
3. [ ] 새 필드를 기준으로 `orderBy`나 복합 쿼리(Where + OrderBy)를 사용한다면 `firestore.indexes.json`에 인덱스 설정을 추가했는가?
4. [ ] 컴포넌트단에 옵셔널 체이닝(`?.`)이나 조건부 렌더링을 적용하여 레거시 데이터 접근 시 터지지 않는지 확인했는가?
5. [ ] `npx tsc --noEmit` 명령어로 전체 타입 검증을 통과하는지 확인했는가?

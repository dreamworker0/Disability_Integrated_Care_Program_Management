---
name: handle-firestore-subcollection
description: Firestore 서브컬렉션을 올바르게 설계하고 보안 규칙을 작성하는 패턴 가이드. 서브컬렉션 신규 추가 또는 권한 오류가 발생했을 때 참고한다.
---

# Firestore 서브컬렉션 설계 & 보안 규칙 가이드

## 1. 언제 서브컬렉션을 사용하는가

| 상황 | 권장 구조 |
|------|----------|
| 상위 문서(기관 등)별로 독립적인 설정을 관리할 때 | 서브컬렉션 ✅ |
| 단순 배열로 관리 가능한 적은 수의 항목 | 배열 필드 ✅ |
| 100개 이상의 항목이 동적으로 추가/삭제됨 | 서브컬렉션 ✅ |
| 항목에 대한 독립적인 보안 규칙이 필요 | 서브컬렉션 ✅ |

---

## 2. 현재 프로젝트의 서브컬렉션 구조

```
organizations/{orgId}/cityHoursSettings/{monthKey}
```

- **부모**: `organizations` (기관 문서)
- **자식**: `cityHoursSettings` (월별 시비 보조 시간 설정)
- **`{monthKey}`** 형식: `YYYY-MM` (예: `2026-05`)

---

## 3. 서브컬렉션 Firestore 규칙 패턴

### ❌ 잘못된 패턴 (가장 흔한 실수)

```
// 최상위에 서브컬렉션 규칙을 작성하면 절대 매칭되지 않음
match /cityHoursSettings/{docId} {
    allow read: if isOrgMember(docId);  // ❌ 이렇게 하면 안됨
}
```

### ✅ 올바른 패턴

```
match /organizations/{orgId} {
    // 기관 문서 규칙
    allow read: if isOrgMember(orgId) || isSuperAdmin();
    allow write: if isOrgAdmin(orgId) || isSuperAdmin();

    // 서브컬렉션은 반드시 부모 match 블록 안에 중첩
    match /cityHoursSettings/{monthKey} {
        allow read: if isOrgMember(orgId);      // ← orgId는 부모에서 상속
        allow write: if isOrgAdmin(orgId) || isSuperAdmin();
    }
}
```

> ⚠️ **핵심**: 서브컬렉션 규칙의 `orgId`는 **부모 match 블록의 와일드카드**를 그대로 참조한다.
> 서브컬렉션 내부에서 `userOrgId()`를 쓸 수도 있지만, 부모 `orgId`와 비교하는 것이 더 명확하다.

---

## 4. 프론트엔드 접근 코드 패턴

### 4.1 서브컬렉션 경로 구성

```typescript
import { collection, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

// 서브컬렉션 문서 참조
const getSubDocRef = (orgId: string, monthKey: string) =>
    doc(db, 'organizations', orgId, 'cityHoursSettings', monthKey);

// 서브컬렉션 전체 컬렉션 참조
const getSubCollectionRef = (orgId: string) =>
    collection(db, 'organizations', orgId, 'cityHoursSettings');
```

### 4.2 CRUD 패턴

```typescript
// 읽기
export const getCityHoursSettings = async (orgId: string, monthKey: string) => {
    const ref = getSubDocRef(orgId, monthKey);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return snap.data();
};

// 쓰기 (upsert)
export const setCityHoursSettings = async (
    orgId: string,
    monthKey: string,
    data: Record<string, unknown>
) => {
    const ref = getSubDocRef(orgId, monthKey);
    await setDoc(ref, { ...data, updatedAt: serverTimestamp() }, { merge: true });
};
```

---

## 5. React 훅에서의 사용 주의사항

### ❌ 잘못된 훅 작성 (HMR 시 무한 루프 유발)

```typescript
// orgId가 undefined일 때 의존성 배열에 넣으면 계속 재실행됨
useEffect(() => {
    if (!orgId) return;
    fetchData(orgId);
}, [orgId, someObjectRef]);  // ❌ 객체 레퍼런스를 의존성으로 넣지 말 것
```

### ✅ 올바른 훅 작성

```typescript
// orgId가 확실히 string인지 확인 후 실행
useEffect(() => {
    if (!orgId || typeof orgId !== 'string') return;
    
    let cancelled = false;
    const fetchData = async () => {
        try {
            const data = await getCityHoursSettings(orgId, monthKey);
            if (!cancelled) setSettings(data);
        } catch (err) {
            if (!cancelled) console.error('시비 설정 로드 실패:', err);
        }
    };
    
    fetchData();
    return () => { cancelled = true; };
}, [orgId, monthKey]);  // ✅ primitive 타입만 의존성으로 사용
```

---

## 6. 권한 오류 디버깅 체크리스트

권한 오류(`Missing or insufficient permissions`)가 발생했을 때 순서대로 확인한다:

1. **규칙 구조 확인**: 서브컬렉션 규칙이 부모 `match` 블록 **안**에 있는가?
2. **orgId 확인**: 서브컬렉션 규칙에서 사용하는 `orgId`가 부모 와일드카드에서 오는가?
3. **인증 클레임 확인**: 로그인된 사용자의 `token.organizationId` 가 올바른 값인가?
   ```typescript
   // 브라우저 콘솔에서 확인
   const token = await auth.currentUser?.getIdTokenResult();
   console.log(token?.claims);  // organizationId 값 확인
   ```
4. **배포 여부 확인**: 규칙 변경 후 반드시 `firebase deploy --only firestore:rules` 실행
5. **SuperAdmin 우회 테스트**: SuperAdmin 계정으로 접근 시 성공하면 일반 규칙 문제

---

## 7. 에이전트 지침

- 서브컬렉션 규칙을 작성할 때 **반드시** 부모 `match` 블록 내부에 중첩시킨다.
- 서브컬렉션 권한 오류가 발생하면 **배포 여부**를 먼저 확인한다 (로컬 규칙 변경 후 미배포가 흔한 원인).
- 새 서브컬렉션 생성 시 `firestore.rules` 수정 → `firebase_validate_security_rules` 도구로 검증 → 배포 순서를 따른다.

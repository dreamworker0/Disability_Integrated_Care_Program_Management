---
name: advanced-zod-error-handling
description: Zod 파싱 실패(unstringifiable 등) 시 어플리케이션 크래시를 방지하고 fallback을 제공하는 견고한 에러 처리 가이드
---

# Zod 고급 에러 핸들링 가이드

Firestore나 외부 API로부터 데이터를 가져올 때, 데이터 구조가 예상과 다르거나 손상된 경우(예: `unstringifiable` 객체) 전체 페이지 렌더링이 크래시되는 것을 막기 위한 가이드라인입니다.

## 핵심 원칙

1. **안전한 파싱**: `schema.parse()` 대신 예외를 던지지 않는 `schema.safeParse()`를 우선 사용합니다.
2. **Fallback 기본값 제공**: 데이터가 손상되었을 경우 렌더링을 멈추지 않도록 `z.catch()`를 활용하여 안전한 기본값을 반환합니다.
3. **손상된 데이터 로깅**: 에러 발생 시, 원본 데이터와 Zod 에러를 묶어서 Sentry나 콘솔에 반드시 기록합니다.

## 구현 패턴

### 1. Fallback 스키마 정의 (z.catch 활용)

데이터를 배열로 가져올 때, 개별 아이템 파싱에 실패하더라도 다른 아이템들은 정상적으로 보이도록 처리합니다.

```typescript
import { z } from 'zod';

// 기본 스키마 정의
const BeneficiarySchema = z.object({
  id: z.string(),
  name: z.string(),
  birthDate: z.string().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

// 안전한 배열 파싱: 에러 발생 시 fallback 처리
// 만약 특정 아이템이 파싱 실패하면, 에러 로그를 남기고 기본 객체를 반환하거나 null 처리 후 필터링
const SafeBeneficiarySchema = BeneficiarySchema.catch((ctx) => {
  console.error('Zod Parsing Error:', ctx.error, 'Input Data:', ctx.input);
  // Sentry.captureException(ctx.error, { extra: { input: ctx.input } });
  
  return {
    id: 'error-id-' + Math.random(),
    name: '데이터 오류',
    status: 'INACTIVE',
  }; // 또는 null을 리턴하고 상위 배열에서 filter(Boolean) 수행
});

// 리스트 패칭 시
export const fetchBeneficiaries = async () => {
  const snapshot = await getDocs(collection(db, 'beneficiaries'));
  const rawData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  
  // 전체 데이터 중 파싱에 성공한(혹은 안전하게 fallback된) 데이터만 반환
  const parsed = z.array(SafeBeneficiarySchema).safeParse(rawData);
  
  if (parsed.success) {
    return parsed.data;
  } else {
    // 전체 배열 파싱 자체가 실패한 극단적 케이스
    console.error('Critical Parse Error:', parsed.error);
    return []; 
  }
};
```

### 2. unstringifiable 방어 로직 (z.preprocess)

Firestore Timestamp나 순환 참조가 포함된 객체 등으로 인해 `JSON.stringify`가 실패(unstringifiable)하는 문제를 막기 위해 데이터를 정제하는 전처리 로직입니다.

```typescript
const SanitizedSchema = z.preprocess((val) => {
  // val이 객체일 경우, 알 수 없는 커스텀 클래스나 순환참조를 제거하고 순수 객체로 변환 시도
  if (val && typeof val === 'object') {
    try {
      return JSON.parse(JSON.stringify(val));
    } catch (e) {
      console.warn('Unstringifiable object detected:', val);
      return {}; // 안전한 빈 객체로 치환
    }
  }
  return val;
}, BeneficiarySchema);
```

## 에이전트 지침
- 데이터 패칭 레이어(Services, Hooks) 코드를 작성할 때, 런타임 크래시를 유발할 수 있는 `schema.parse()`의 직접 사용을 지양하고 위 패턴을 적용하세요.

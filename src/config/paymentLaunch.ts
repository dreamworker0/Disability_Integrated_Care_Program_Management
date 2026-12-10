/**
 * paymentLaunch — 유료화 시작 시각
 *
 * 2027년 12월 31일까지는 무료다(2026-12-10 결정). 그 전에는 관리자 결제 메뉴를 숨기고
 * 결제 화면 주소로 들어와도 대시보드로 돌려보낸다. 시각이 지나면 배포 없이 저절로 열린다.
 *
 * 랜딩·FAQ·업데이트 소식의 "2027년까지 무료 · 2028년부터 1인당 5,000원" 안내와 같은 날짜다 —
 * 날짜를 바꾸면 그 문구들(src/components/auth/LandingPage.tsx, src/lib/faqData.ts)도 함께 고친다.
 *
 * 화면에서만 막는다. 결제 주문 함수(createOrder)는 그대로라, 이것은 보안 경계가 아니라
 * 아직 받지 않는 요금을 실수로 결제하지 않게 하는 안내용 차단이다.
 */

/** 유료화 시작 — 2028-01-01 00:00 한국 시간 */
export const PAYMENT_LAUNCH_AT = new Date('2028-01-01T00:00:00+09:00');

/** 지금 결제 메뉴·화면을 열어도 되는지 */
export function isPaymentOpen(now: Date = new Date()): boolean {
  return now.getTime() >= PAYMENT_LAUNCH_AT.getTime();
}

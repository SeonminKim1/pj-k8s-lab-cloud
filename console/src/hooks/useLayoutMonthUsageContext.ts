import { createContext, useContext } from 'react';
import type { UsageReport } from '../types/usage';

/**
 * 레이아웃이 받은 이번 달 사용량(`useLayoutMonthUsage`). 목록의 "{M}월 사용" 열이 쓴다(042).
 * 받기 전·실패면 null이므로, 제공자 밖은 `undefined`로 구분한다.
 */
export const LayoutMonthUsageContext = createContext<
  UsageReport | null | undefined
>(undefined);

/** 레이아웃의 이번 달 사용량을 읽는다(null이면 모름). 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useLayoutMonthUsageContext(): UsageReport | null {
  const report = useContext(LayoutMonthUsageContext);
  if (report === undefined) {
    throw new Error('LayoutMonthUsageContext 제공자 밖에서 불렀다');
  }
  return report;
}

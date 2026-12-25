import { createContext, useContext } from 'react';
import type { QuotaHandle } from './useQuota';

/**
 * 레이아웃의 쿼터(`useQuota`). 사이드바와 같은 값을 화면(사용량의 "지금 실행 중인 자원")에 준다.
 * 화면은 쿼터 요청을 따로 보내지 않는다(029 SPEC "다른 기능에 넘기는 규칙").
 */
export const QuotaContext = createContext<QuotaHandle | null>(null);

/** 레이아웃의 쿼터를 읽는다. 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useQuotaContext(): QuotaHandle {
  const quota = useContext(QuotaContext);
  if (quota === null) {
    throw new Error('QuotaContext 제공자 밖에서 불렀다');
  }
  return quota;
}

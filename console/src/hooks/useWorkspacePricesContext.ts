import { createContext, useContext } from 'react';

/**
 * 레이아웃이 받은 크기별 시간당 단가(`useWorkspaceSizes`). 사이드바 합계와 같은 값을 화면(목록의 요금 칸)에
 * 준다. 받기 전·실패면 null이므로, 제공자 밖은 `undefined`로 구분한다.
 */
export const WorkspacePricesContext = createContext<
  ReadonlyMap<string, number> | null | undefined
>(undefined);

/** 레이아웃의 크기별 단가를 읽는다(null이면 모름). 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useWorkspacePricesContext(): ReadonlyMap<
  string,
  number
> | null {
  const prices = useContext(WorkspacePricesContext);
  if (prices === undefined) {
    throw new Error('WorkspacePricesContext 제공자 밖에서 불렀다');
  }
  return prices;
}

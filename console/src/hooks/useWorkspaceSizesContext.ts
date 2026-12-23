import { createContext, useContext } from 'react';
import type { WorkspaceSizeOption } from '../types/workspace';

/**
 * 레이아웃이 받은 크기 목록(`useWorkspaceSizes`). 상세 화면의 사양(CPU·메모리·디스크)에 쓴다.
 * 받기 전·실패면 null이므로, 제공자 밖은 `undefined`로 구분한다. 단가만 필요하면 `WorkspacePricesContext`.
 */
export const WorkspaceSizesContext = createContext<
  ReadonlyMap<string, WorkspaceSizeOption> | null | undefined
>(undefined);

/** 레이아웃의 크기 목록을 읽는다(null이면 모름). 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useWorkspaceSizesContext(): ReadonlyMap<
  string,
  WorkspaceSizeOption
> | null {
  const sizes = useContext(WorkspaceSizesContext);
  if (sizes === undefined) {
    throw new Error('WorkspaceSizesContext 제공자 밖에서 불렀다');
  }
  return sizes;
}

import { createContext, useContext } from 'react';
import type { ToastApi } from './useToasts';

/**
 * 레이아웃의 토스트 띄우기·닫기(`useToasts`의 `show`·`dismiss`). 안정된 함수만 담아 토스트가 바뀌어도
 * 읽는 화면이 다시 그려지지 않는다(PLAN "토스트 Context에는 안정된 함수만").
 */
export const ToastContext = createContext<ToastApi | null>(null);

/** 레이아웃의 토스트 함수를 읽는다. 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useToastContext(): ToastApi {
  const api = useContext(ToastContext);
  if (api === null) {
    throw new Error('ToastContext 제공자 밖에서 불렀다');
  }
  return api;
}

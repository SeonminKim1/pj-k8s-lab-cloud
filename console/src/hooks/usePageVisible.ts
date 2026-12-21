import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

function isVisible(): boolean {
  return document.visibilityState !== 'hidden';
}

/** 탭이 보이는지. `visibilitychange`를 구독하고 언마운트 때 해제한다. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, isVisible);
}

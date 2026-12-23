import { act } from '@testing-library/react';

// jsdom에는 matchMedia가 없다. 폭 하나(넓은가)만 흉내 내는 대체를 둔다. 기본은 넓은 화면이고,
// 테스트가 `setWideLayout`으로 바꾸면 `(min-width: …)` 질의의 change 이벤트가 간다.
let wide = true;
type Listener = (event: MediaQueryListEvent) => void;
// 구독한 함수 → 질의 결과를 채워 부르는 함수.
const listeners = new Map<Listener, () => void>();

function matches(query: string): boolean {
  return query.includes('min-width') ? wide : !wide;
}

/** jsdom용 `window.matchMedia` 대체를 단다(`setup.ts`가 부른다). */
export function installMatchMedia(): void {
  window.matchMedia = (query: string): MediaQueryList => {
    const list = {
      media: query,
      get matches() {
        return matches(query);
      },
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => {
        listeners.set(listener, () =>
          listener({
            matches: matches(query),
            media: query,
          } as MediaQueryListEvent),
        );
      },
      removeEventListener: (_type: string, listener: Listener) => {
        listeners.delete(listener);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
    return list as unknown as MediaQueryList;
  };
}

/** 화면 폭을 바꾸고 구독자에게 알린다. */
export function setWideLayout(value: boolean): void {
  // 실제 MediaQueryList처럼 일치 여부가 바뀔 때만 알린다.
  if (wide === value) return;
  wide = value;
  act(() => {
    for (const notify of listeners.values()) notify();
  });
}

/** 테스트 사이 상태를 지운다(넓은 화면, 구독 없음). */
// 지워지지 않은 구독이 있으면 다음 테스트에 새지 않게 한다.
export function resetMatchMedia(): void {
  wide = true;
  listeners.clear();
}

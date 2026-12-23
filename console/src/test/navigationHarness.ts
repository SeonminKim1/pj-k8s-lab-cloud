import { act } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import {
  MemoryRouter,
  parsePath,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from 'react-router';

/**
 * 경로가 바뀌어도 hook을 내리지 않는 라우터 wrapper(레이아웃 hook처럼 모든 경로에 걸쳐 사는 것용).
 * `go`로 이동하고, `location()`으로 지금 경로와 state를 본다. 처음 위치에 state를 실을 수 있다.
 */
export function createNavigationHarness(
  initialEntry = '/',
  initialState: unknown = null,
): {
  wrapper: (props: { children: ReactNode }) => ReactNode;
  /** 경로로 옮기거나, 숫자면 방문 기록에서 그만큼 옮긴다(-1은 뒤로). */
  go: (to: string | number) => void;
  location: () => { path: string; state: unknown };
} {
  let navigate: NavigateFunction | null = null;
  let current = { path: initialEntry, state: initialState };

  function Probe(): null {
    const nav = useNavigate();
    const loc = useLocation();
    useEffect(() => {
      navigate = nav;
      current = { path: loc.pathname + loc.search, state: loc.state };
    }, [nav, loc]);
    return null;
  }

  function wrapper({ children }: { children: ReactNode }): ReactNode {
    return createElement(
      MemoryRouter,
      { initialEntries: [{ ...parsePath(initialEntry), state: initialState }] },
      createElement(Probe),
      children,
    );
  }

  return {
    wrapper,
    go: (to) => {
      act(() => {
        // navigate는 숫자·경로 오버로드가 따로라 타입을 좁혀 각각 부른다.
        if (typeof to === 'number') void navigate?.(to);
        else void navigate?.(to);
      });
    },
    location: () => current,
  };
}

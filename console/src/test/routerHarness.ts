import { createElement, useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { vi, type Mock } from 'vitest';

/** 기록한 location. */
export type SeenLocation = { path: string; state: unknown };

/** hook을 `path`에 두고, 그 밖의 경로로 이동하면 기록하는 라우터 wrapper를 만든다. */
export function createRouterHarness(options: {
  path: string;
  initialEntry: string | { pathname: string; search?: string; state?: unknown };
}): {
  wrapper: (props: { children: ReactNode }) => ReactNode;
  onLocation: Mock<(location: SeenLocation) => void>;
  lastLocation: () => SeenLocation | undefined;
} {
  const onLocation = vi.fn<(location: SeenLocation) => void>();

  function LocationSpy(): null {
    const location = useLocation();
    useEffect(() => {
      onLocation({
        path: location.pathname + location.search,
        state: location.state,
      });
    }, [location]);
    return null;
  }

  function wrapper({ children }: { children: ReactNode }): ReactNode {
    return createElement(
      MemoryRouter,
      { initialEntries: [options.initialEntry] },
      createElement(LocationSpy),
      createElement(
        Routes,
        null,
        createElement(Route, { path: options.path, element: children }),
        createElement(Route, { path: '*', element: null }),
      ),
    );
  }

  return {
    wrapper,
    onLocation,
    lastLocation: () => onLocation.mock.lastCall?.[0],
  };
}

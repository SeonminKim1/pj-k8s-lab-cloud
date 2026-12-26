import { act, renderHook } from '@testing-library/react';
import { StrictMode, createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNavigationHarness } from '../test/navigationHarness';
import type { ToastInput, ToastTone } from '../types/toast';
import { useToastContext } from './useToastContext';
import { TOAST_DURATION_MS, useToasts } from './useToasts';

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(value: DocumentVisibilityState): void {
  visibility = value;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function input(key: string, tone: ToastTone = 'info'): ToastInput {
  return { key, tone, title: `${key} 문구`, detail: null, action: null };
}

function renderToasts(options: { strict?: boolean; path?: string } = {}) {
  const harness = createNavigationHarness(options.path ?? '/');
  const wrapper = ({ children }: { children: ReactNode }): ReactNode => {
    const routed = harness.wrapper({ children });
    return options.strict ? createElement(StrictMode, null, routed) : routed;
  };
  const view = renderHook(() => useToasts(), { wrapper });
  const keys = (): string[] => view.result.current.toasts.map((t) => t.key);
  const show = (item: ToastInput): void => {
    act(() => view.result.current.show(item));
  };
  const advance = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  return { ...view, keys, show, advance, go: harness.go };
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useToasts', () => {
  it('show는 새 id로 맨 위에 붙이고, dismiss는 그 토스트만 지운다', () => {
    const { result, keys, show } = renderToasts();
    show(input('a'));
    show(input('b'));
    expect(keys()).toEqual(['b', 'a']);
    const ids = result.current.toasts.map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
    act(() => result.current.dismiss(ids[0]));
    expect(keys()).toEqual(['a']);
  });

  it('show·dismiss·setHold와 api는 토스트가 바뀌어도 같다', () => {
    const { result, show } = renderToasts();
    const { show: first, dismiss, setHold, api } = result.current;
    show(input('a'));
    expect(result.current.api).toBe(api);
    expect(api).toEqual({ show: first, dismiss });
    expect(result.current.show).toBe(first);
    expect(result.current.dismiss).toBe(dismiss);
    expect(result.current.setHold).toBe(setHold);
  });

  it('성공 토스트는 5초 뒤 사라지고 실패 토스트는 남는다', () => {
    const { keys, show, advance } = renderToasts();
    show(input('ok'));
    show(input('err', 'error'));
    advance(TOAST_DURATION_MS - 1);
    expect(keys()).toEqual(['err', 'ok']);
    advance(1);
    expect(keys()).toEqual(['err']);
    advance(60_000);
    expect(keys()).toEqual(['err']);
  });

  it('다른 토스트가 붙어도 이미 세던 토스트는 처음부터 다시 세지 않는다', () => {
    const { keys, show, advance } = renderToasts();
    show(input('a'));
    advance(3_000);
    show(input('b'));
    advance(2_000);
    expect(keys()).toEqual(['b']);
    advance(3_000);
    expect(keys()).toEqual([]);
  });

  it('같은 key로 바뀌면 5초를 처음부터 센다', () => {
    const { keys, show, advance } = renderToasts();
    show(input('a'));
    advance(4_000);
    show(input('a'));
    advance(4_000);
    expect(keys()).toEqual(['a']);
    advance(1_000);
    expect(keys()).toEqual([]);
  });

  it('마우스가 올라가 있던 토스트가 같은 key로 바뀌면 새 토스트도 멈춘다(초점 멈춤은 넘기지 않는다)', () => {
    const { result, keys, show, advance } = renderToasts();
    show(input('a'));
    show(input('b'));
    const [b, a] = result.current.toasts.map((t) => t.id);
    act(() => result.current.setHold({ id: a, reason: 'hover', held: true }));
    act(() => result.current.setHold({ id: b, reason: 'focus', held: true }));
    show(input('a'));
    show(input('b'));
    advance(60_000);
    // 마우스 멈춤만 넘어가 a는 남고, b는 5초 뒤 사라졌다.
    expect(keys()).toEqual(['a']);
    const newA = result.current.toasts[0].id;
    act(() =>
      result.current.setHold({ id: newA, reason: 'hover', held: false }),
    );
    advance(TOAST_DURATION_MS);
    expect(keys()).toEqual([]);
  });

  it('멈춘 동안 세지 않고, 풀리면 5초를 처음부터 센다', () => {
    const { result, keys, show, advance } = renderToasts();
    show(input('a'));
    const id = result.current.toasts[0].id;
    advance(4_000);
    act(() => result.current.setHold({ id, reason: 'hover', held: true }));
    advance(60_000);
    expect(keys()).toEqual(['a']);
    act(() => result.current.setHold({ id, reason: 'hover', held: false }));
    advance(TOAST_DURATION_MS - 1);
    expect(keys()).toEqual(['a']);
    advance(1);
    expect(keys()).toEqual([]);
  });

  it('마우스와 초점은 따로 센다: 둘 다 풀려야 다시 센다', () => {
    const { result, keys, show, advance } = renderToasts();
    show(input('a'));
    const id = result.current.toasts[0].id;
    act(() => {
      result.current.setHold({ id, reason: 'hover', held: true });
      result.current.setHold({ id, reason: 'focus', held: true });
    });
    act(() => result.current.setHold({ id, reason: 'hover', held: false }));
    advance(60_000);
    expect(keys()).toEqual(['a']);
    act(() => result.current.setHold({ id, reason: 'focus', held: false }));
    advance(TOAST_DURATION_MS);
    expect(keys()).toEqual([]);
  });

  it('한 토스트를 멈춰도 다른 토스트는 그대로 센다', () => {
    const { result, keys, show, advance } = renderToasts();
    show(input('a'));
    show(input('b'));
    const idA = result.current.toasts.find((t) => t.key === 'a')?.id ?? -1;
    act(() => result.current.setHold({ id: idA, reason: 'focus', held: true }));
    advance(TOAST_DURATION_MS);
    expect(keys()).toEqual(['a']);
  });

  it('탭이 숨으면 세지 않고, 다시 보이면 5초를 처음부터 센다', () => {
    const { keys, show, advance } = renderToasts();
    show(input('a'));
    advance(4_000);
    setVisibility('hidden');
    advance(60_000);
    expect(keys()).toEqual(['a']);
    setVisibility('visible');
    advance(TOAST_DURATION_MS - 1);
    expect(keys()).toEqual(['a']);
    advance(1);
    expect(keys()).toEqual([]);
  });

  it('경로가 바뀌면 모두 지우고, 쿼리만 바뀌면 그대로 둔다', () => {
    const { keys, show, go } = renderToasts();
    show(input('a', 'error'));
    go('/?q=lab');
    expect(keys()).toEqual(['a']);
    go('/usage');
    expect(keys()).toEqual([]);
  });

  it('경로가 바뀐 렌더에서 띄운 토스트는 지우지 않는다(새 화면의 마운트 토스트)', () => {
    const harness = createNavigationHarness('/');
    const view = renderHook(() => useToasts(), { wrapper: harness.wrapper });
    act(() => view.result.current.show(input('old', 'error')));
    harness.go('/usage');
    act(() => view.result.current.show(input('new', 'error')));
    expect(view.result.current.toasts.map((t) => t.key)).toEqual(['new']);
  });

  it('숨김 중에 붙은 성공 토스트는 보일 때부터 5초를 센다', () => {
    const { keys, show, advance } = renderToasts();
    setVisibility('hidden');
    show(input('a'));
    advance(60_000);
    expect(keys()).toEqual(['a']);
    setVisibility('visible');
    advance(TOAST_DURATION_MS);
    expect(keys()).toEqual([]);
  });

  it('StrictMode에서도 5초에 한 번 사라진다(타이머가 겹치거나 남지 않는다)', () => {
    const { keys, show, advance } = renderToasts({ strict: true });
    show(input('a'));
    advance(TOAST_DURATION_MS - 1);
    expect(keys()).toEqual(['a']);
    advance(1);
    expect(keys()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('언마운트하면 타이머가 남지 않는다', () => {
    const { show, unmount } = renderToasts();
    show(input('a'));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('useToastContext', () => {
  it('제공자 밖에서 부르면 예외', () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    expect(() => renderHook(() => useToastContext())).toThrow(
      'ToastContext 제공자 밖에서 불렀다',
    );
    consoleError.mockRestore();
  });
});

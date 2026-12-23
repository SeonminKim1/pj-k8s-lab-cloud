import { act, renderHook } from '@testing-library/react';
import type { KeyboardEvent } from 'react';
import { describe, expect, it } from 'vitest';
import { setWideLayout } from '../test/matchMedia';
import { createNavigationHarness } from '../test/navigationHarness';
import { useSidebarDisclosure } from './useSidebarDisclosure';

function key(name: string): KeyboardEvent {
  return { key: name } as KeyboardEvent;
}

function renderDisclosure() {
  const harness = createNavigationHarness();
  const view = renderHook(() => useSidebarDisclosure(), {
    wrapper: harness.wrapper,
  });
  return { ...view, go: harness.go };
}

describe('useSidebarDisclosure', () => {
  it('처음은 닫혀 있고, toggle로 열고 닫는다', () => {
    const { result } = renderDisclosure();
    expect(result.current.open).toBe(false);
    act(() => result.current.toggle());
    expect(result.current.open).toBe(true);
    act(() => result.current.toggle());
    expect(result.current.open).toBe(false);
  });

  it('경로가 바뀌면 닫힌다', () => {
    const { result, go } = renderDisclosure();
    act(() => result.current.toggle());
    go('/usage');
    expect(result.current.open).toBe(false);
  });

  it('열었던 경로로 돌아와도 닫혀 있다', () => {
    const { result, go } = renderDisclosure();
    act(() => result.current.toggle());
    go('/usage');
    go('/');
    expect(result.current.open).toBe(false);
  });

  it('같은 경로로 다시 이동해도(지금 화면 메뉴를 다시 누름) 닫힌다', () => {
    const { result, go } = renderDisclosure();
    act(() => result.current.toggle());
    go('/');
    expect(result.current.open).toBe(false);
  });

  it('열린 채 Esc를 누르면 닫고 초점을 메뉴 버튼으로 옮긴다', () => {
    const { result } = renderDisclosure();
    const button = document.createElement('button');
    document.body.append(button);
    result.current.menuButtonRef.current = button;
    act(() => result.current.toggle());

    act(() => result.current.onKeyDown(key('Escape')));
    expect(result.current.open).toBe(false);
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it('닫혀 있거나 Esc가 아니면 아무것도 하지 않는다', () => {
    const { result } = renderDisclosure();
    const button = document.createElement('button');
    document.body.append(button);
    result.current.menuButtonRef.current = button;
    act(() => result.current.onKeyDown(key('Escape')));
    expect(document.activeElement).not.toBe(button);

    act(() => result.current.toggle());
    act(() => result.current.onKeyDown(key('Enter')));
    expect(result.current.open).toBe(true);
    button.remove();
  });

  it('넓어지면 닫힘으로 되돌리고, 다시 좁혀도 닫혀 있다', () => {
    setWideLayout(false);
    const { result } = renderDisclosure();
    act(() => result.current.toggle());
    setWideLayout(true);
    expect(result.current.open).toBe(false);
    setWideLayout(false);
    expect(result.current.open).toBe(false);
  });

  it('좁아지는 변화는 펼침을 바꾸지 않는다', () => {
    const { result } = renderDisclosure();
    act(() => result.current.toggle());
    setWideLayout(false);
    expect(result.current.open).toBe(true);
  });
});

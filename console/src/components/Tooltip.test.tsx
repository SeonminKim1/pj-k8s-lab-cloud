import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyboardFocus } from './keyboardFocus';
import { Tooltip } from './Tooltip';

/** 열린 툴팁(문서 끝에 그린다, aria-hidden이라 role로 찾지 않는다). */
function bubble(): HTMLElement | null {
  return document.querySelector('[data-tooltip]');
}

function renderTip(options: { truncated?: boolean } = {}) {
  const view = render(
    <>
      <Tooltip
        text="2026-12-26 22:58"
        onlyWhenTruncated={options.truncated !== undefined}
      >
        <time tabIndex={0} dateTime="2026-12-26T13:58:00.000Z">
          3분 전
        </time>
      </Tooltip>
      <Tooltip text="두 번째">
        <span tabIndex={0}>다른 대상</span>
      </Tooltip>
    </>,
  );
  const target = screen.getByText('3분 전');
  if (options.truncated !== undefined) {
    Object.defineProperty(target, 'scrollWidth', {
      configurable: true,
      value: options.truncated ? 200 : 100,
    });
    Object.defineProperty(target, 'clientWidth', {
      configurable: true,
      value: 100,
    });
  }
  return { ...view, target, other: screen.getByText('다른 대상') };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(keyboardFocus, 'isVisible').mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Tooltip', () => {
  it('마우스를 올리면 바로 열고, 글자는 보이기만 한다(aria-hidden, 문서 끝)', () => {
    const { target } = renderTip();
    expect(bubble()).toBeNull();
    fireEvent.pointerEnter(target);
    expect(bubble()).toHaveTextContent('2026-12-26 22:58');
    expect(bubble()).toHaveAttribute('aria-hidden', 'true');
    expect(bubble()?.parentElement).toBe(document.body);
  });

  it('손가락 누르기(pointerType touch)에는 열지 않는다', () => {
    const { target } = renderTip();
    fireEvent.pointerEnter(target, { pointerType: 'touch' });
    expect(bubble()).toBeNull();
  });

  it('나가면 100ms 뒤 닫고, 그 사이 툴팁 위로 오면 닫지 않는다', () => {
    const { target } = renderTip();
    fireEvent.pointerEnter(target);
    fireEvent.pointerLeave(target);
    act(() => vi.advanceTimersByTime(99));
    expect(bubble()).not.toBeNull();
    fireEvent.pointerEnter(bubble() as HTMLElement);
    act(() => vi.advanceTimersByTime(500));
    expect(bubble()).not.toBeNull();

    fireEvent.pointerLeave(bubble() as HTMLElement);
    act(() => vi.advanceTimersByTime(100));
    expect(bubble()).toBeNull();
  });

  it('키보드 초점이면 열고, 초점이 떠나면 닫는다', () => {
    const { target } = renderTip();
    act(() => target.focus());
    expect(bubble()).not.toBeNull();
    act(() => target.blur());
    act(() => vi.advanceTimersByTime(100));
    expect(bubble()).toBeNull();
  });

  it('마우스로 누른 뒤 코드가 옮긴 초점(focus-visible 아님)에는 열지 않는다', () => {
    vi.mocked(keyboardFocus.isVisible).mockReturnValue(false);
    const { target } = renderTip();
    act(() => target.focus());
    expect(bubble()).toBeNull();
  });

  it('Esc는 닫고, 초점이 대상에 있으면 바깥으로 번지지 않는다', () => {
    const { target } = renderTip();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    act(() => target.focus());
    fireEvent.keyDown(target, { key: 'Escape' });
    expect(bubble()).toBeNull();
    expect(outside).not.toHaveBeenCalled();
    window.removeEventListener('keydown', outside);
  });

  it('초점이 대상에 없을 때(마우스로 연) Esc는 닫되 바깥에도 보낸다', () => {
    const { target } = renderTip();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    fireEvent.pointerEnter(target);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(bubble()).toBeNull();
    expect(outside).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outside);
  });

  it('Esc로 닫은 뒤에는 나갔다 다시 들어오거나 초점을 다시 받을 때까지 열지 않는다', () => {
    const { target } = renderTip();
    fireEvent.pointerEnter(target);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.pointerEnter(target);
    expect(bubble()).toBeNull();

    fireEvent.pointerLeave(target);
    fireEvent.pointerEnter(target);
    expect(bubble()).not.toBeNull();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    act(() => target.focus());
    expect(bubble()).toBeNull();
    act(() => target.blur());
    act(() => target.focus());
    expect(bubble()).not.toBeNull();
  });

  it('닫혀 있을 때의 Esc는 건드리지 않는다', () => {
    renderTip();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(outside).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outside);
  });

  it('스크롤과 창 크기 변경에 닫는다', () => {
    const { target } = renderTip();
    fireEvent.pointerEnter(target);
    fireEvent.scroll(window);
    expect(bubble()).toBeNull();
    fireEvent.pointerEnter(target);
    fireEvent(window, new Event('resize'));
    expect(bubble()).toBeNull();
  });

  it('한 번에 하나만 열린다', () => {
    const { target, other } = renderTip();
    fireEvent.pointerEnter(target);
    fireEvent.pointerEnter(other);
    const bubbles = document.querySelectorAll('[data-tooltip]');
    expect(bubbles).toHaveLength(1);
    expect(bubbles[0]).toHaveTextContent('두 번째');
  });

  it('onlyWhenTruncated면 잘렸을 때만 연다', () => {
    const { target, unmount } = renderTip({ truncated: false });
    fireEvent.pointerEnter(target);
    expect(bubble()).toBeNull();
    unmount();

    const truncated = renderTip({ truncated: true });
    fireEvent.pointerEnter(truncated.target);
    expect(bubble()).not.toBeNull();
  });

  it('열린 채 사라지면 툴팁도 사라지고 남은 예약이 없다', () => {
    const { target, unmount } = renderTip();
    fireEvent.pointerEnter(target);
    fireEvent.pointerLeave(target);
    unmount();
    expect(bubble()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MINUTE_CLOCK_INTERVAL_MS, useMinuteClock } from './useMinuteClock';

const START = new Date(2026, 11, 25, 9, 0, 0).getTime();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useMinuteClock', () => {
  it('마운트 때의 지금 시각', () => {
    const { result } = renderHook(() => useMinuteClock());
    expect(result.current).toBe(START);
  });

  it('1분이 되기 전에는 바뀌지 않고, 1분마다 다시 읽는다', () => {
    const { result } = renderHook(() => useMinuteClock());
    act(() => {
      vi.advanceTimersByTime(MINUTE_CLOCK_INTERVAL_MS - 1);
    });
    expect(result.current).toBe(START);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(START + MINUTE_CLOCK_INTERVAL_MS);
    act(() => {
      vi.advanceTimersByTime(MINUTE_CLOCK_INTERVAL_MS);
    });
    expect(result.current).toBe(START + 2 * MINUTE_CLOCK_INTERVAL_MS);
  });

  it('언마운트하면 타이머를 해제한다', () => {
    const { unmount } = renderHook(() => useMinuteClock());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

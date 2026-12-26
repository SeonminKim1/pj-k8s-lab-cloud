import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RefreshIndicator } from './RefreshIndicator';

/** 줄어드는 막대(장식이라 role로 찾지 않는다). */
function fill(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[data-counting]');
}

const NOW = Date.parse('2026-12-26T00:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RefreshIndicator', () => {
  it('"자동 새로 고침" 글자(간격 숫자 없음)와, 예약 간격만큼 줄어드는 막대', () => {
    const { container } = render(
      <RefreshIndicator
        seconds={30}
        nextRefresh={{ at: NOW, delayMs: 30_000 }}
      />,
    );
    expect(screen.getByText('자동 새로 고침')).toBeInTheDocument();
    expect(fill(container)).toHaveStyle({
      '--drain-duration': '30000ms',
      '--drain-delay': '-0ms',
    });
    // 막대는 장식이다.
    expect(fill(container)?.parentElement).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('늦게 그려지면 지난 시간만큼 앞당겨 시작한다', () => {
    const { container } = render(
      <RefreshIndicator
        seconds={5}
        nextRefresh={{ at: NOW - 2_000, delayMs: 5_000 }}
      />,
    );
    expect(fill(container)).toHaveStyle({ '--drain-delay': '-2000ms' });
  });

  it('요청 중(null)이면 막대가 비어 있고 움직이지 않는다', () => {
    const { container } = render(
      <RefreshIndicator seconds={5} nextRefresh={null} />,
    );
    expect(fill(container)).toBeNull();
    expect(screen.getByText('자동 새로 고침')).toBeInTheDocument();
  });

  it('새 예약이 오면 막대를 새로 그린다(같은 예약이면 그대로)', () => {
    const { container, rerender } = render(
      <RefreshIndicator
        seconds={30}
        nextRefresh={{ at: NOW, delayMs: 30_000 }}
      />,
    );
    const first = fill(container);
    rerender(
      <RefreshIndicator
        seconds={30}
        nextRefresh={{ at: NOW, delayMs: 30_000 }}
      />,
    );
    expect(fill(container)).toBe(first);

    vi.setSystemTime(NOW + 30_000);
    rerender(
      <RefreshIndicator
        seconds={5}
        nextRefresh={{ at: NOW + 30_000, delayMs: 5_000 }}
      />,
    );
    expect(fill(container)).not.toBe(first);
    expect(fill(container)).toHaveStyle({
      '--drain-duration': '5000ms',
      '--drain-delay': '-0ms',
    });
  });

  it('간격을 아직 모르면 글자가 없다', () => {
    render(<RefreshIndicator seconds={null} nextRefresh={null} />);
    expect(screen.queryByText(/새로 고침/)).toBeNull();
  });
});

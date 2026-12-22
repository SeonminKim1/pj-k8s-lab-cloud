import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UsageDailyChart } from './UsageDailyChart';

afterEach(() => {
  vi.restoreAllMocks();
});

const days = Array.from({ length: 31 }, (_, index) => ({
  date: `2026-12-${String(index + 1).padStart(2, '0')}`,
  usageMs: index === 1 ? 5_400_000 : 0,
  amount: index === 1 ? '150.00' : '0.00',
}));

describe('UsageDailyChart', () => {
  // jsdom은 폭이 0이라 `ResponsiveContainer`가 svg를 그리지 않는다. 막대·툴팁과 svg에 초점이 들어가지
  // 않는지(`accessibilityLayer` 끔)는 브라우저에서 확인한다. 여기서는 숨김과 경고·에러 없음만 본다.
  it('aria-hidden이고 경고 없이 마운트된다', () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const { container } = render(<UsageDailyChart days={days} />);
    const root = container.firstElementChild;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

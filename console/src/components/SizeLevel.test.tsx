import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SizeLevel } from './SizeLevel';

describe('SizeLevel', () => {
  it('막대 수만큼 그리고 앞에서부터 채운다. 높이는 뒤로 갈수록 4px씩 높다(최대 14px)', () => {
    const { container } = render(<SizeLevel level={{ filled: 2, total: 3 }} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    const bars = [...root.children] as HTMLElement[];
    expect(bars.map((bar) => bar.style.height)).toEqual([
      '6px',
      '10px',
      '14px',
    ]);
    const filled = bars.map((bar) => bar.className);
    expect(filled[0]).toBe(filled[1]);
    expect(filled[1]).not.toBe(filled[2]);
  });

  it('막대가 많아도 최소 4px', () => {
    const { container } = render(<SizeLevel level={{ filled: 1, total: 5 }} />);
    const bars = [...(container.firstElementChild as HTMLElement).children];
    expect((bars[0] as HTMLElement).style.height).toBe('4px');
  });
});

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QuotaBar } from './QuotaBar';

function fillOf(container: HTMLElement): HTMLElement {
  const fill = container.querySelector<HTMLElement>(
    '[aria-hidden="true"] > span',
  );
  if (fill === null) throw new Error('채움이 없다');
  return fill;
}

describe('QuotaBar', () => {
  it('장식이라 화면 읽기에서 숨긴다', () => {
    const { container } = render(<QuotaBar ratio={0.5} reached={false} />);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('비율만큼 채운다', () => {
    const { container } = render(<QuotaBar ratio={0.75} reached={false} />);
    expect(fillOf(container).style.width).toBe('75%');
  });

  it('범위를 벗어나면 0~100%로 자른다', () => {
    const over = render(<QuotaBar ratio={1.4} reached />);
    expect(fillOf(over.container).style.width).toBe('100%');
    const under = render(<QuotaBar ratio={-0.2} reached={false} />);
    expect(fillOf(under.container).style.width).toBe('0%');
  });

  it('닿음 여부를 표시 속성으로 넘긴다(색은 CSS)', () => {
    const { container } = render(<QuotaBar ratio={1} reached size="sm" />);
    expect(container.firstElementChild).toHaveAttribute('data-reached', 'true');
    expect(container.firstElementChild).toHaveAttribute('data-size', 'sm');
  });
});

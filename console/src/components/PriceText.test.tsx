import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PriceText } from './PriceText';

describe('PriceText', () => {
  it.each([
    [{ kind: 'none' } as const, '—'],
    [{ kind: 'free' } as const, '과금 없음'],
    [{ kind: 'freeKeepFiles' } as const, '과금 없음 · 파일 보존'],
    [{ kind: 'perHour', price: 1200 } as const, '시간당 1,200원'],
  ])('%o → %s', (price, text) => {
    render(<PriceText price={price} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('준비 중은 단가와 "준비되면 과금"', () => {
    render(<PriceText price={{ kind: 'perHourPending', price: 100 }} />);
    expect(screen.getByText('시간당 100원')).toBeInTheDocument();
    expect(screen.getByText('준비되면 과금')).toBeInTheDocument();
  });
});

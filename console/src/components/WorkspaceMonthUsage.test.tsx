import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { MonthUsageView } from '../types/usage';
import { WorkspaceMonthUsage } from './WorkspaceMonthUsage';

function renderUsage(usage: MonthUsageView) {
  const onRetry = vi.fn();
  render(
    <MemoryRouter>
      <WorkspaceMonthUsage usage={usage} onRetry={onRetry} />
    </MemoryRouter>,
  );
  return {
    onRetry,
    region: screen.getByRole('region', { name: '이번 달 사용' }),
  };
}

describe('WorkspaceMonthUsage', () => {
  it('불러오는 중', () => {
    const { region } = renderUsage({ status: 'loading' });
    expect(region).toHaveTextContent('불러오는 중…');
  });

  it('실패면 문구와 다시 시도', async () => {
    const { region, onRetry } = renderUsage({
      status: 'failed',
      error: ErrorCode.NETWORK_ERROR,
    });
    expect(region).toHaveTextContent('이번 달 사용을 불러오지 못했어요.');
    await userEvent.click(
      screen.getByRole('button', { name: '이번 달 사용 다시 시도' }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('사용이 없으면 0분·0.00원(다른 금액 표기와 같다)', () => {
    const { region } = renderUsage({
      status: 'ready',
      selection: { kind: 'none' },
    });
    expect(region).toHaveTextContent('0분');
    expect(region).toHaveTextContent('0.00원');
  });

  it('사용 시간과 금액을 이름-값 쌍으로 보인다(053)', () => {
    const { region } = renderUsage({
      status: 'ready',
      selection: { kind: 'none' },
    });
    const terms = within(region).getAllByRole('term');
    expect(terms.map((t) => t.textContent)).toEqual(['사용 시간', '금액']);
    const values = within(region).getAllByRole('definition');
    expect(values.map((v) => v.textContent)).toEqual(['0분', '0.00원']);
  });

  it('구분할 수 없으면 사용량 화면으로 안내하고 금액을 보이지 않는다', () => {
    const { region } = renderUsage({
      status: 'ready',
      selection: { kind: 'ambiguous' },
    });
    expect(region).toHaveTextContent('구분할 수 없어요');
    expect(region).not.toHaveTextContent('원');
  });

  it('반영 지연 안내와 사용량 보기 링크는 늘 있다', () => {
    renderUsage({ status: 'loading' });
    expect(screen.getByText(/몇 분 늦게 반영돼요/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '사용량 보기' })).toHaveAttribute(
      'href',
      '/usage',
    );
  });
});

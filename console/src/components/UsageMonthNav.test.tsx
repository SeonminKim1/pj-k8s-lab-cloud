import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { UsageMonth } from '../types/usage';
import { UsageMonthNav, type UsageMonthNavProps } from './UsageMonthNav';

const november: UsageMonth = { year: 2026, month: 11 };
const december: UsageMonth = { year: 2026, month: 12 };

function props(overrides: Partial<UsageMonthNavProps>): UsageMonthNavProps {
  return {
    month: november,
    canGoPrev: true,
    canGoNext: true,
    nextIsLast: false,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onReload: vi.fn(),
    ...overrides,
  };
}

describe('UsageMonthNav', () => {
  it('달 제목을 보이고 status 영역에도 둔다', () => {
    render(<UsageMonthNav {...props({})} />);
    expect(
      screen.getByRole('heading', { level: 1, name: '2026년 11월 (UTC)' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2026년 11월 (UTC)');
  });

  it('달을 모르면 "사용량" 제목과 빈 status 영역', () => {
    render(
      <UsageMonthNav
        {...props({ month: null, canGoPrev: false, canGoNext: false })}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: '사용량' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: '이전 달' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '다음 달' })).toBeDisabled();
  });

  it('버튼은 콜백을 부르고 꺼짐 상태를 따른다', async () => {
    const handlers = props({ month: null, canGoPrev: false, canGoNext: false });
    const { rerender } = render(<UsageMonthNav {...handlers} />);
    // 달을 몰라도 새로 고침은 켜져 있다.
    await userEvent.click(screen.getByRole('button', { name: '새로 고침' }));
    expect(handlers.onReload).toHaveBeenCalledOnce();
    rerender(
      <UsageMonthNav {...handlers} month={november} canGoPrev canGoNext />,
    );
    await userEvent.click(screen.getByRole('button', { name: '이전 달' }));
    await userEvent.click(screen.getByRole('button', { name: '다음 달' }));
    expect(handlers.onPrev).toHaveBeenCalledOnce();
    expect(handlers.onNext).toHaveBeenCalledOnce();
  });

  it('다음 달이 마지막이면 누를 때 초점을 이전 달로 옮긴다', async () => {
    const base = props({ nextIsLast: true });
    const { rerender } = render(<UsageMonthNav {...base} />);
    await userEvent.click(screen.getByRole('button', { name: '다음 달' }));
    expect(base.onNext).toHaveBeenCalledOnce();
    const prev = screen.getByRole('button', { name: '이전 달' });
    expect(prev).toHaveFocus();
    rerender(<UsageMonthNav {...base} month={december} canGoNext={false} />);
    expect(prev).toHaveFocus();
  });

  it('다음 달이 마지막이 아니면 초점을 그대로 둔다', async () => {
    const base = props({ month: { year: 2026, month: 10 } });
    const { rerender } = render(<UsageMonthNav {...base} />);
    const next = screen.getByRole('button', { name: '다음 달' });
    await userEvent.click(next);
    rerender(<UsageMonthNav {...base} month={november} nextIsLast />);
    expect(next).toHaveFocus();
  });

  it('누르지 않았는데 다음 달 버튼이 꺼지면(뒤로 가기 등) 초점을 옮기지 않는다', async () => {
    const base = props({ month: { year: 2026, month: 10 } });
    const { rerender } = render(<UsageMonthNav {...base} />);
    // 다음 달을 눌렀지만 달이 바뀌지 않은 채 지나간 뒤에도 남는 표시가 없다.
    await userEvent.click(screen.getByRole('button', { name: '다음 달' }));
    const reload = screen.getByRole('button', { name: '새로 고침' });
    reload.focus();
    rerender(<UsageMonthNav {...base} month={december} canGoNext={false} />);
    expect(reload).toHaveFocus();
  });

  it('titleRef로 제목에 초점을 옮길 수 있다', () => {
    const titleRef = { current: null as HTMLHeadingElement | null };
    render(<UsageMonthNav {...props({ titleRef })} />);
    titleRef.current?.focus();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });
});

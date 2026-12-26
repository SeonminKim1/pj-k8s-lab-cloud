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
    loading: false,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onReload: vi.fn(),
    ...overrides,
  };
}

describe('UsageMonthNav', () => {
  it('달 제목을 글자로 보이고(제목 요소가 아니다) status 영역에도 둔다', () => {
    const { container } = render(<UsageMonthNav {...props({})} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(container).toHaveTextContent(/^2026년 11월/);
    expect(container).not.toHaveTextContent('UTC');
    expect(screen.getByRole('status')).toHaveTextContent('2026년 11월');
  });

  it('달을 모르면 달 글자를 비우고 status 영역도 빈다', () => {
    const { container } = render(
      <UsageMonthNav
        {...props({ month: null, canGoPrev: false, canGoNext: false })}
      />,
    );
    // 버튼은 아이콘이라 보이는 글자가 없다(044).
    expect(container.textContent).toBe('');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: '이전 달' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '다음 달' })).toBeDisabled();
  });

  it('버튼 셋은 이름만 있는 아이콘이고 이전 달 → 달 제목 → 다음 달 → 새로 고침 순이다', () => {
    const { container } = render(<UsageMonthNav {...props({})} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      '이전 달',
      '다음 달',
      '새로 고침',
    ]);
    for (const button of buttons) {
      expect(button).toHaveTextContent(/^$/);
      // 보이는 툴팁을 두지 않는다.
      expect(button).not.toHaveAttribute('title');
    }
    const title = screen.getByText('2026년 11월', {
      selector: 'p:not([role])',
    });
    expect(
      buttons[0].compareDocumentPosition(title) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      title.compareDocumentPosition(buttons[1]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // 사용량 화면의 장식 규칙(024).
    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('불러오는 중에만 새로 고침 아이콘이 돌고 버튼은 켜진 채다', () => {
    const { rerender } = render(
      <UsageMonthNav {...props({ loading: true })} />,
    );
    const reload = screen.getByRole('button', { name: '새로 고침' });
    expect(reload).toBeEnabled();
    expect(reload.querySelector('svg')).toHaveAttribute(
      'data-spinning',
      'true',
    );
    rerender(<UsageMonthNav {...props({ loading: false })} />);
    expect(reload.querySelector('svg')).toHaveAttribute(
      'data-spinning',
      'false',
    );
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
});

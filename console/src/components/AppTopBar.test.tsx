import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppTopBar, type AppTopBarProps } from './AppTopBar';

function renderBar(patch: Partial<AppTopBarProps> = {}) {
  const props: AppTopBarProps = {
    monthlyTotal: null,
    menuOpen: false,
    sidebarId: 'sidebar',
    onToggleMenu: vi.fn(),
    ...patch,
  };
  render(<AppTopBar {...props} />);
  return props;
}

describe('AppTopBar', () => {
  it('제품 이름을 보인다. 금액을 모르면 금액 자리는 비어 있다', () => {
    renderBar();
    const bar = screen.getByRole('banner');
    expect(bar).toHaveTextContent('K8s Lab Console');
    expect(bar).not.toHaveTextContent('사용');
  });

  it('그 달 금액을 "N월 사용 금액"으로 보인다', () => {
    renderBar({
      monthlyTotal: { month: { year: 2026, month: 12 }, amount: '1234.50' },
    });
    expect(screen.getByRole('banner')).toHaveTextContent(
      '12월 사용 1,234.50원',
    );
  });

  it('메뉴 버튼은 펼침 상태와 여닫는 사이드바를 알리고, 누르면 토글한다', async () => {
    const props = renderBar({ menuOpen: true });
    const button = screen.getByRole('button', { name: '메뉴' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', 'sidebar');
    await userEvent.click(button);
    expect(props.onToggleMenu).toHaveBeenCalledTimes(1);
  });

  it('메뉴 버튼에서 누른 키를 올린다', async () => {
    const onMenuKeyDown = vi.fn();
    renderBar({ onMenuKeyDown });
    screen.getByRole('button', { name: '메뉴' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onMenuKeyDown).toHaveBeenCalledTimes(1);
  });
});

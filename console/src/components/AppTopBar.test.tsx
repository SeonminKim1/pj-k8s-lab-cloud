import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import { AppTopBar, type AppTopBarProps } from './AppTopBar';

const READY_USER: AppTopBarProps['user'] = {
  status: 'ready',
  user: { id: 'u1', email: 'a-very-long-email-address@example.com' },
};

function renderBar(patch: Partial<AppTopBarProps> = {}) {
  const props: AppTopBarProps = {
    monthlyTotal: null,
    menuOpen: false,
    sidebarId: 'sidebar',
    onToggleMenu: vi.fn(),
    user: READY_USER,
    onRetryUser: vi.fn(),
    onShowUsage: vi.fn(),
    onLogout: vi.fn(),
    ...patch,
  };
  render(
    <MemoryRouter>
      <AppTopBar {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('AppTopBar', () => {
  it('제품 이름을 보인다. 금액을 모르면 금액 자리는 비어 있다', () => {
    renderBar();
    const bar = screen.getByRole('banner');
    expect(bar).toHaveTextContent('K8s Lab Console');
    expect(bar).not.toHaveTextContent('사용');
  });

  it('로고와 제품 이름이 목록(/)으로 가는 링크 하나다', () => {
    renderBar();
    expect(
      screen.getByRole('link', { name: 'K8s Lab Console' }),
    ).toHaveAttribute('href', '/');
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

  describe('계정 메뉴(037 SPEC "계정 메뉴")', () => {
    function accountButton(): HTMLElement {
      return screen.getByRole('button', { name: '계정 메뉴' });
    }

    it('상단바 안의 계정 버튼은 이메일을 설명으로 가진다', () => {
      renderBar();
      const button = accountButton();
      expect(screen.getByRole('banner')).toContainElement(button);
      expect(button).toHaveAttribute('aria-haspopup', 'menu');
      expect(button).toHaveAccessibleDescription(
        'a-very-long-email-address@example.com',
      );
    });

    it('열면 이메일 전체를 머리에 보이고 항목은 사용량 보기·로그아웃', async () => {
      renderBar();
      await userEvent.click(accountButton());
      const menu = screen.getByRole('menu', { name: '계정 메뉴' });
      expect(
        menu.parentElement?.querySelector(':scope > :not([role="menu"])'),
      ).toHaveTextContent('a-very-long-email-address@example.com');
      expect(
        screen.getAllByRole('menuitem').map((item) => item.textContent),
      ).toEqual(['사용량 보기', '로그아웃']);
      expect(
        screen.getByRole('menuitem', { name: '사용량 보기' }),
      ).toHaveFocus();
    });

    it('사용량 보기·로그아웃을 고르면 콜백을 부르고 초점은 계정 버튼', async () => {
      const props = renderBar();
      await userEvent.click(accountButton());
      await userEvent.click(
        screen.getByRole('menuitem', { name: '사용량 보기' }),
      );
      expect(props.onShowUsage).toHaveBeenCalledTimes(1);
      expect(accountButton()).toHaveFocus();
      await userEvent.click(accountButton());
      await userEvent.click(screen.getByRole('menuitem', { name: '로그아웃' }));
      expect(props.onLogout).toHaveBeenCalledTimes(1);
    });

    it('키보드: 아래 화살표로 열고 Esc로 닫으면 계정 버튼으로', async () => {
      renderBar();
      accountButton().focus();
      await userEvent.keyboard('{ArrowDown}');
      expect(
        screen.getByRole('menuitem', { name: '사용량 보기' }),
      ).toHaveFocus();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(accountButton()).toHaveFocus();
    });

    it('불러오는 중: 머리 "불러오는 중…", 설명 없음, 로그아웃은 고를 수 있다', async () => {
      const props = renderBar({ user: { status: 'loading' } });
      expect(accountButton()).not.toHaveAttribute('aria-describedby');
      await userEvent.click(accountButton());
      expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('menuitem', { name: '로그아웃' }));
      expect(props.onLogout).toHaveBeenCalledTimes(1);
    });

    it('실패: 머리·설명이 실패 문구이고 맨 위에 "내 정보 다시 시도"', async () => {
      const props = renderBar({
        user: { status: 'error', error: ErrorCode.NETWORK_ERROR },
      });
      expect(accountButton()).toHaveAccessibleDescription(
        '내 정보를 불러오지 못했어요',
      );
      await userEvent.click(accountButton());
      expect(
        screen.getAllByRole('menuitem').map((item) => item.textContent),
      ).toEqual(['내 정보 다시 시도', '사용량 보기', '로그아웃']);
      await userEvent.click(
        screen.getByRole('menuitem', { name: '내 정보 다시 시도' }),
      );
      expect(props.onRetryUser).toHaveBeenCalledTimes(1);
      expect(accountButton()).toHaveFocus();
    });
  });

  it('체험 계정이면 머리와 계정 버튼 설명이 "체험 계정"이다(046)', async () => {
    renderBar({
      user: {
        status: 'ready',
        user: { id: 'trial', email: 'trial@k8slab.invalid' },
      },
    });
    const button = screen.getByRole('button', { name: '계정 메뉴' });
    expect(button).toHaveAccessibleDescription('체험 계정');
    await userEvent.click(button);
    const menu = screen.getByRole('menu', { name: '계정 메뉴' });
    expect(
      menu.parentElement?.querySelector(':scope > :not([role="menu"])'),
    ).toHaveTextContent('체험 계정');
    expect(document.body).not.toHaveTextContent('trial@k8slab.invalid');
  });
});

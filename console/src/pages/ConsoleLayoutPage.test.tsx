import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import { useCurrentUser, type CurrentUserState } from '../hooks/useCurrentUser';
import { useWorkspacePolling } from '../hooks/useWorkspacePolling';
import { initialWorkspacePollingState } from '../lib/workspacePollingReducer';
import { ConsoleLayoutPage } from './ConsoleLayoutPage';

vi.mock('../hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }));
const useCurrentUserMock = vi.mocked(useCurrentUser);
// 레이아웃의 목록 폴링은 이 테스트의 대상이 아니다(useWorkspacePolling.test.ts).
vi.mock('../hooks/useWorkspacePolling', () => ({
  useWorkspacePolling: vi.fn(),
}));
vi.mocked(useWorkspacePolling).mockReturnValue({
  state: initialWorkspacePollingState,
  retry: vi.fn(),
  reload: vi.fn(),
  refreshNow: vi.fn(() => Promise.resolve()),
});

function renderPage(state: CurrentUserState, path = '/') {
  const handle = { state, retry: vi.fn(), logout: vi.fn() };
  useCurrentUserMock.mockReturnValue(handle);
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<ConsoleLayoutPage />}>
          <Route path="/" element={<p>본문</p>} />
          <Route path="/usage" element={<p>사용량 본문</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  return handle;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('ConsoleLayoutPage', () => {
  it('머리글 아래 main에 본문 라우트를 그린다', () => {
    renderPage({ status: 'loading' });
    expect(screen.getByRole('banner')).toHaveTextContent('K8s Lab Console');
    expect(screen.getByRole('main')).toHaveTextContent('본문');
  });

  it('불러오는 중에는 이메일 자리를 비우고 로그아웃은 누를 수 있다', async () => {
    const handle = renderPage({ status: 'loading' });
    expect(
      screen.queryByRole('button', { name: '내 정보 다시 시도' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(handle.logout).toHaveBeenCalled();
  });

  it('내 이메일을 보인다', () => {
    renderPage({
      status: 'ready',
      user: { id: 'u1', email: 'a@example.com' },
    });
    expect(screen.getByRole('banner')).toHaveTextContent('a@example.com');
  });

  it('실패하면 이메일 자리에 다시 시도 버튼을 보이고 누르면 hook에 올린다', async () => {
    const handle = renderPage({
      status: 'error',
      error: ErrorCode.NETWORK_ERROR,
    });
    const retry = screen.getByRole('button', { name: '내 정보 다시 시도' });
    expect(retry).toHaveTextContent('다시 시도');
    await userEvent.click(retry);
    expect(handle.retry).toHaveBeenCalled();
    expect(screen.getByRole('main')).toHaveTextContent('본문');
  });

  it('화면 링크: 지금 화면에 aria-current를 붙이고 누르면 옮긴다', async () => {
    renderPage({ status: 'loading' });
    const nav = screen.getByRole('navigation', { name: '화면' });
    expect(nav).toBeInTheDocument();
    const workspace = screen.getByRole('link', { name: 'Workspace' });
    const usage = screen.getByRole('link', { name: '사용량' });
    expect(workspace).toHaveAttribute('aria-current', 'page');
    expect(usage).not.toHaveAttribute('aria-current');

    await userEvent.click(usage);
    expect(screen.getByRole('main')).toHaveTextContent('사용량 본문');
    expect(usage).toHaveAttribute('aria-current', 'page');
    expect(workspace).not.toHaveAttribute('aria-current');
  });

  it('쿼리가 있어도 사용량 링크가 지금 화면이다', () => {
    renderPage({ status: 'loading' }, '/usage?month=2026-11');
    expect(screen.getByRole('link', { name: '사용량' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Workspace' })).not.toHaveAttribute(
      'aria-current',
    );
  });
});

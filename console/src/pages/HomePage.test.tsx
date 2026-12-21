import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import { useCurrentUser, type CurrentUserState } from '../hooks/useCurrentUser';
import { HomePage } from './HomePage';

vi.mock('../hooks/useCurrentUser', () => ({ useCurrentUser: vi.fn() }));
const useCurrentUserMock = vi.mocked(useCurrentUser);

function renderPage(state: CurrentUserState) {
  const handle = { state, retry: vi.fn(), logout: vi.fn() };
  useCurrentUserMock.mockReturnValue(handle);
  render(<HomePage />);
  return handle;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('HomePage', () => {
  it('불러오는 중에도 제목과 로그아웃이 보인다', () => {
    renderPage({ status: 'loading' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'K8s Lab Console' }),
    ).toBeInTheDocument();
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '로그아웃' }),
    ).toBeInTheDocument();
  });

  it('내 이메일을 보이고 로그아웃을 누르면 hook에 올린다', async () => {
    const handle = renderPage({
      status: 'ready',
      user: { id: 'u1', email: 'a@example.com' },
    });
    expect(screen.getByText('a@example.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(handle.logout).toHaveBeenCalled();
  });

  it('에러면 문구와 다시 시도 버튼을 보인다', async () => {
    const handle = renderPage({
      status: 'error',
      error: ErrorCode.NETWORK_ERROR,
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      ErrorCode.NETWORK_ERROR.message,
    );
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(handle.retry).toHaveBeenCalled();
  });
});

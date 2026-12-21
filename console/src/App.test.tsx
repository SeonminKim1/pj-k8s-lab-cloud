import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { getMe, login } from './data/authRepository';
import { sessionRepository } from './data/sessionRepository';

// 실제 네트워크·저장소에 붙지 않는다.
vi.mock('./data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));
vi.mock('./data/authRepository', () => ({
  getMe: vi.fn(),
  login: vi.fn(),
  signup: vi.fn(),
}));

const readMock = vi.mocked(sessionRepository.read);
const getMeMock = vi.mocked(getMe);
const session = { accessToken: 'tok', expiresAt: Date.now() + 60_000 };

function renderAt(path: string): void {
  window.history.pushState(null, '', path);
  render(<App />);
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('App 라우트 접근 제한', () => {
  it('로그인 안 했으면 /에서 안내 없이 /login으로 간다', () => {
    readMock.mockReturnValue(null);
    renderAt('/?x=1');
    expect(
      screen.getByRole('heading', { level: 1, name: '로그인' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getMeMock).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/login');
  });

  it('로그인 화면으로 보낼 때 넘긴 원래 경로로 로그인 뒤 돌아간다', async () => {
    readMock.mockReturnValue(null);
    vi.mocked(login).mockImplementation(async () => {
      readMock.mockReturnValue(session); // 저장한 뒤부터 로그인 상태
      return { accessToken: 'tok', expiresIn: 3600 };
    });
    getMeMock.mockReturnValue(new Promise(() => {}));
    renderAt('/?x=1');
    await userEvent.type(screen.getByLabelText('이메일'), 'a@example.com');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'password1');
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'K8s Lab Console' }),
    ).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe('/?x=1');
  });

  it('로그인했으면 /에서 첫 화면을 보인다', async () => {
    readMock.mockReturnValue(session);
    getMeMock.mockResolvedValue({ id: 'u1', email: 'a@example.com' });
    renderAt('/');
    expect(await screen.findByText('a@example.com')).toBeInTheDocument();
  });

  it.each(['/login', '/signup'])(
    '로그인했으면 %s에서 /로 보낸다',
    async (path) => {
      readMock.mockReturnValue(session);
      getMeMock.mockReturnValue(new Promise(() => {}));
      renderAt(path);
      expect(
        screen.getByRole('heading', { level: 1, name: 'K8s Lab Console' }),
      ).toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
    },
  );

  it('로그인 안 했으면 /signup에서 가입 화면을 보인다', () => {
    readMock.mockReturnValue(null);
    renderAt('/signup');
    expect(
      screen.getByRole('heading', { level: 1, name: '가입' }),
    ).toBeInTheDocument();
  });

  it('로그인했으면 모르는 경로에서 /로 간다', async () => {
    readMock.mockReturnValue(session);
    getMeMock.mockResolvedValue({ id: 'u1', email: 'a@example.com' });
    renderAt('/nowhere');
    expect(await screen.findByText('a@example.com')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('로그인 안 했으면 모르는 경로에서 / 를 거쳐 /login으로 간다', () => {
    readMock.mockReturnValue(null);
    renderAt('/nowhere');
    // /로 간 뒤 로그인 안 했으므로 다시 /login
    expect(window.location.pathname).toBe('/login');
  });
});

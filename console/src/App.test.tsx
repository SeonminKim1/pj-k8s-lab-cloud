import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { getMe, login } from './data/authRepository';
import { sessionRepository } from './data/sessionRepository';
import { getUsage } from './data/usageRepository';
import { listWorkspaces, listWorkspaceSizes } from './data/workspaceRepository';

// 실제 네트워크·저장소에 붙지 않는다.
vi.mock('./data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));
vi.mock('./data/authRepository', () => ({
  getMe: vi.fn(),
  login: vi.fn(),
  signup: vi.fn(),
}));
vi.mock('./data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  stopWorkspace: vi.fn(),
  startWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
  listWorkspaceSizes: vi.fn(),
  createWorkspace: vi.fn(),
}));

vi.mock('./data/usageRepository', () => ({ getUsage: vi.fn() }));

const readMock = vi.mocked(sessionRepository.read);
const getUsageMock = vi.mocked(getUsage);
const getMeMock = vi.mocked(getMe);
const listMock = vi.mocked(listWorkspaces);
const session = { accessToken: 'tok', expiresAt: Date.now() + 60_000 };

function renderAt(path: string): void {
  window.history.pushState(null, '', path);
  render(<App />);
}

beforeEach(() => {
  listMock.mockReturnValue(new Promise(() => {}));
  // 레이아웃이 사이드바 요금·상단바 금액을 위해 부른다. 이 테스트의 대상이 아니라 끝나지 않게 둔다.
  vi.mocked(listWorkspaceSizes).mockReturnValue(new Promise(() => {}));
  getUsageMock.mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  vi.resetAllMocks();
});

/** 로그인 뒤 첫 화면(머리글 + workspace 목록). */
function listHeading(): HTMLElement {
  return screen.getByRole('heading', { level: 1, name: 'Workspace' });
}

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
      await screen.findByRole('heading', { level: 1, name: 'Workspace' }),
    ).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe('/?x=1');
  });

  it('로그인했으면 /에서 머리글과 workspace 목록을 보인다', async () => {
    readMock.mockReturnValue(session);
    getMeMock.mockResolvedValue({ id: 'u1', email: 'a@example.com' });
    listMock.mockResolvedValue([]);
    renderAt('/');
    expect(await screen.findByText('a@example.com')).toBeInTheDocument();
    expect(listHeading()).toBeInTheDocument();
    expect(
      await screen.findByText(
        '아직 workspace가 없어요. 만들면 브라우저에서 바로 JupyterLab을 열 수 있어요.',
      ),
    ).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledWith('tok', expect.any(AbortSignal));
  });

  it.each(['/login', '/signup'])(
    '로그인했으면 %s에서 /로 보낸다',
    async (path) => {
      readMock.mockReturnValue(session);
      getMeMock.mockReturnValue(new Promise(() => {}));
      renderAt(path);
      expect(listHeading()).toBeInTheDocument();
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

describe('App 사용량 화면', () => {
  it('머리글 링크로 /usage에 가면 지연 로딩한 사용량 화면을 보인다', async () => {
    readMock.mockReturnValue(session);
    getMeMock.mockReturnValue(new Promise(() => {}));
    getUsageMock.mockReturnValue(new Promise(() => {}));
    renderAt('/');
    expect(listHeading()).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: '사용량' }));
    expect(window.location.pathname).toBe('/usage');
    expect(
      await screen.findByRole('heading', { level: 1, name: '사용량' }),
    ).toBeInTheDocument();
    expect(getUsageMock).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'tok', month: null }),
    );
    await userEvent.click(screen.getByRole('link', { name: 'Workspace' }));
    expect(listHeading()).toBeInTheDocument();
  });

  it('로그인 안 했으면 /usage에서 원래 주소와 함께 /login으로 간다', () => {
    readMock.mockReturnValue(null);
    renderAt('/usage?month=2026-11');
    expect(window.location.pathname).toBe('/login');
    expect(getUsageMock).not.toHaveBeenCalled();
  });
});

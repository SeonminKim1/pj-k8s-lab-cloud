import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ReactElement } from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMe } from '../data/authRepository';
import {
  writeClipboardText,
  writeClipboardTextFrom,
} from '../data/clipboardClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  listWorkspaceSizes,
  stopWorkspace,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { UsageWorkspace } from '../types/usage';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { ConsoleLayoutPage } from './ConsoleLayoutPage';
import { WorkspaceDetailPage } from './WorkspaceDetailPage';
import { WorkspaceListPage } from './WorkspaceListPage';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  listWorkspaceSizes: vi.fn(),
  getWorkspace: vi.fn(),
  stopWorkspace: vi.fn(),
  startWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
}));
vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/authRepository', () => ({ getMe: vi.fn() }));
vi.mock('../data/clipboardClient', () => ({
  writeClipboardText: vi.fn(),
  writeClipboardTextFrom: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const sizesMock = vi.mocked(listWorkspaceSizes);
const getMock = vi.mocked(getWorkspace);
const stopMock = vi.mocked(stopWorkspace);
const deleteMock = vi.mocked(deleteWorkspace);
const usageMock = vi.mocked(getUsage);
const meMock = vi.mocked(getMe);
const writeTextMock = vi.mocked(writeClipboardText);
const writeFromMock = vi.mocked(writeClipboardTextFrom);
const readMock = vi.mocked(sessionRepository.read);

function ws(
  name: string,
  status: WorkspaceStatus = 'running',
  patch: Partial<Workspace> = {},
): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: 'http://lab1.example/',
    createdAt: new Date('2026-12-10T05:00:00.000Z'),
    ...patch,
  };
}

function usageReport(workspaces: UsageWorkspace[]) {
  return {
    month: { year: 2026, month: 12 },
    total: { usageMs: 0, amount: '0.00' },
    days: [],
    workspaces,
  };
}

let navigateTo: NavigateFunction = () => {};
let listState: unknown = undefined;

/** 테스트에서 경로를 옮기려고 navigate를 꺼낸다. */
function NavGrabber(): null {
  const navigate = useNavigate();
  useEffect(() => {
    navigateTo = navigate;
  }, [navigate]);
  return null;
}

function ListProbe(): ReactElement {
  const location = useLocation();
  useEffect(() => {
    listState = location.state;
  });
  return <h1 tabIndex={-1}>목록 화면</h1>;
}

/** `realList`면 `/`에 실제 목록 화면을 둔다(삭제 뒤 토스트까지 이어서 본다). */
function renderPage(path = '/workspaces/lab1', { realList = false } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NavGrabber />
      <Routes>
        <Route element={<ConsoleLayoutPage />}>
          <Route
            path="/"
            element={realList ? <WorkspaceListPage /> : <ListProbe />}
          />
          <Route path="/workspaces/:name" element={<WorkspaceDetailPage />} />
          <Route path="/usage" element={<p>사용량 화면</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

async function flush(): Promise<void> {
  await act(async () => {});
}

function toastRegion(): HTMLElement {
  return screen.getByRole('region', { name: '알림' });
}

beforeEach(() => {
  listState = undefined;
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
  meMock.mockResolvedValue({ id: 'u1', email: 'me@example.com' });
  listMock.mockResolvedValue([ws('lab1'), ws('lab2')]);
  usageMock.mockResolvedValue(
    usageReport([
      {
        name: 'lab1',
        firstDate: '2026-12-10',
        lastDate: '2026-12-11',
        usageMs: 90 * 60_000,
        amount: '1500.00',
      },
    ]),
  );
  sizesMock.mockResolvedValue({
    defaultSize: 'small',
    items: [
      {
        size: 'small',
        cpuMillicores: 500,
        memoryBytes: 1024 ** 3,
        storageBytes: 5 * 1024 ** 3,
        pricePerHour: 1000,
      },
    ],
  });
});
afterEach(() => {
  vi.clearAllMocks();
  for (const mock of [listMock, getMock, stopMock, deleteMock, usageMock]) {
    mock.mockReset();
  }
});

describe('상세 화면', () => {
  it('주소로 바로 열면 머리·개요·접속·이번 달 사용을 보인다', async () => {
    renderPage();
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    await flush();
    expect(
      screen.getByRole('heading', { level: 1, name: 'lab1' }),
    ).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: '위치' });
    expect(
      within(crumbs).getByRole('link', { name: 'Workspace' }),
    ).toHaveAttribute('href', '/');
    const main = screen.getByRole('main');
    expect(within(main).getByText('실행 중')).toBeInTheDocument();
    expect(
      within(main).getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    ).toBeEnabled();

    const overview = screen.getByRole('region', { name: '개요' });
    expect(within(overview).getByText('인스턴스 유형')).toBeInTheDocument();
    expect(within(overview).getByText('small')).toBeInTheDocument();
    // 053: 타입 앞 로고는 꾸밈(alt 빈 값), 단위는 숨기지 않고 값과 함께 읽힌다.
    const typeValue = within(overview).getByText('notebook');
    expect(typeValue.querySelector('img')).toHaveAttribute('alt', '');
    expect(overview).toHaveTextContent('0.5 vCPU');
    expect(overview).toHaveTextContent('1 GiB');
    expect(overview).toHaveTextContent('5 GiB');
    expect(overview).toHaveTextContent('과금하지 않아요');
    expect(overview).toHaveTextContent('시간당 1,000원');

    const access = screen.getByRole('region', { name: '접속' });
    expect(access).toHaveTextContent('http://lab1.example/');
    expect(access).toHaveTextContent('열기를 누르면 토큰 없이 바로 들어가요.');
    expect(access).toHaveTextContent(
      '토큰은 비밀번호와 같아요. 다른 사람과 공유하지 마세요.',
    );
    // 읽기 영역은 복사 전에도 늘 있다(새로 붙인 live region은 잘 읽히지 않는다).
    expect(within(access).getByRole('status')).toBeEmptyDOMElement();

    const usage = screen.getByRole('region', { name: '이번 달 사용' });
    expect(usage).toHaveTextContent('1시간 30분');
    expect(usage).toHaveTextContent('1,500.00원');
    expect(
      within(usage).getByRole('link', { name: '사용량 보기' }),
    ).toHaveAttribute('href', '/usage');
  });

  it('실패면 머리 아래에 사유를 보인다', async () => {
    listMock.mockResolvedValue([
      ws('lab1', 'failed', { reason: 'crash_loop' }),
    ]);
    renderPage();
    await flush();
    const band = screen.getByText(/계속 종료되고 있어요/);
    // 053: 굵은 짧은 사유를 문장 앞에 둔다.
    expect(band.querySelector('strong')).toHaveTextContent('계속 종료됨');
  });

  it('유휴로 자동 중지됐으면 머리 아래 안내', async () => {
    listMock.mockResolvedValue([
      ws('lab1', 'stopped', { desiredState: 'stopped', stopReason: 'idle' }),
    ]);
    renderPage();
    await flush();
    const band = screen.getByText(/오래 쓰지 않아 자동으로 중지했어요/);
    expect(band).toHaveTextContent(
      '자동 중지 오래 쓰지 않아 자동으로 중지했어요. 파일은 그대로 있으니 시작하면 이어서 쓸 수 있어요.',
    );
    expect(band.querySelector('strong')).toHaveTextContent('자동 중지');
  });

  it('유저가 멈췄으면 자동 중지 안내가 없다', async () => {
    listMock.mockResolvedValue([
      ws('lab1', 'stopped', { desiredState: 'stopped', stopReason: 'user' }),
    ]);
    renderPage();
    await flush();
    expect(screen.getByRole('region', { name: '개요' })).toBeInTheDocument();
    expect(screen.queryByText(/자동으로 중지했어요/)).not.toBeInTheDocument();
  });

  it('처음 불러오기 실패면 다시 시도로 다시 부른다', async () => {
    listMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    renderPage();
    await flush();
    expect(
      screen.getByText(ErrorCode.NETWORK_ERROR.message),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'workspace 다시 시도' }),
    );
    await flush();
    expect(screen.getByRole('region', { name: '개요' })).toBeInTheDocument();
  });

  it('없는 이름이면 찾을 수 없음과 목록으로 링크', async () => {
    renderPage('/workspaces/nope');
    await flush();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'workspace를 찾을 수 없어요',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '목록으로' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('region', { name: '개요' })).toBeNull();
  });

  it('URL이 없으면 URL 복사가 꺼진다', async () => {
    listMock.mockResolvedValue([ws('lab1', 'pending', { url: null })]);
    renderPage();
    await flush();
    expect(screen.getByText('실행되면 보여요')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'lab1 접속 URL 복사' }),
    ).toBeDisabled();
  });
});

describe('동작', () => {
  it('메뉴의 중지는 요청하고 결과를 토스트로 보인다', async () => {
    stopMock.mockResolvedValue(undefined);
    renderPage();
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 중지' }));
    await flush();
    expect(stopMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1' }),
    );
    expect(toastRegion()).toHaveTextContent('lab1 중지를 요청했어요');
  });

  it('URL 복사·토큰 복사는 클립보드에 쓰고 성공 토스트는 띄우지 않는다(053)', async () => {
    const written: string[] = [];
    writeTextMock.mockImplementation(async (text) => {
      written.push(text);
    });
    writeFromMock.mockImplementation(async (text) => {
      written.push(await text());
    });
    getMock.mockResolvedValue({ ...ws('lab1'), token: 'secret' });
    renderPage();
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 접속 URL 복사' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 토큰 복사' }),
    );
    await flush();
    expect(written).toEqual(['http://lab1.example/', 'secret']);
    // 복사 결과는 접속 카드의 복사됨과 읽기 문장으로 알린다. 버튼 이름은 그대로다.
    const access = screen.getByRole('region', { name: '접속' });
    expect(
      within(access).getByRole('button', { name: 'lab1 접속 URL 복사' }),
    ).toHaveTextContent('복사됨');
    expect(
      within(access).getByRole('button', { name: 'lab1 토큰 복사' }),
    ).toHaveTextContent('복사됨');
    await waitFor(() =>
      expect(within(access).getByRole('status')).toHaveTextContent(
        'lab1 토큰을 복사했어요',
      ),
    );
    expect(
      screen.queryByRole('region', { name: '알림' }),
    ).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('secret');
  });

  it('삭제는 이름을 입력한 뒤 요청하고, 받아들여지면 목록으로 옮긴다', async () => {
    deleteMock.mockResolvedValue(undefined);
    renderPage();
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    const dialog = screen.getByRole('dialog', { name: 'workspace 삭제' });
    await userEvent.type(within(dialog).getByRole('textbox'), 'lab1');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'lab1 삭제' }),
    );
    await flush();
    expect(deleteMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1' }),
    );
    expect(
      screen.getByRole('heading', { name: '목록 화면' }),
    ).toBeInTheDocument();
    expect(listState).toEqual({ deletedWorkspace: 'lab1' });
  });

  it('삭제 뒤 목록 화면이 성공 토스트를 띄우고 제목에 초점, 경로 변경에 지워지지 않는다', async () => {
    deleteMock.mockResolvedValue(undefined);
    renderPage('/workspaces/lab1', { realList: true });
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    const dialog = screen.getByRole('dialog', { name: 'workspace 삭제' });
    listMock.mockResolvedValue([]);
    await userEvent.type(within(dialog).getByRole('textbox'), 'lab1');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'lab1 삭제' }),
    );
    await flush();
    const title = screen.getByRole('heading', { level: 1, name: 'Workspace' });
    expect(title).toHaveFocus();
    expect(toastRegion()).toHaveTextContent(
      'lab1 삭제를 요청했어요정리가 끝나면 목록에서 사라져요.',
    );
    await flush();
    expect(toastRegion()).toHaveTextContent(
      'lab1 삭제를 요청했어요정리가 끝나면 목록에서 사라져요.',
    );
  });

  it('이름만 바뀌면 다시 마운트해 앞 이름의 삭제 결과로 옮기지 않는다', async () => {
    let resolveDelete: () => void = () => {};
    deleteMock.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveDelete = resolve;
      }),
    );
    renderPage();
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    const dialog = screen.getByRole('dialog', { name: 'workspace 삭제' });
    await userEvent.type(within(dialog).getByRole('textbox'), 'lab1');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'lab1 삭제' }),
    );

    act(() => {
      void navigateTo('/workspaces/lab2');
    });
    await flush();
    expect(
      screen.getByRole('heading', { level: 1, name: 'lab2' }),
    ).toBeInTheDocument();
    resolveDelete();
    await flush();
    expect(
      screen.getByRole('heading', { level: 1, name: 'lab2' }),
    ).toBeInTheDocument();
    expect(listState).toBeUndefined();
  });
});

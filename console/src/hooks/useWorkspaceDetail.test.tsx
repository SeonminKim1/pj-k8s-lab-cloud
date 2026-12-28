import { act, render, screen } from '@testing-library/react';
import { useEffect, type ReactElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeClipboardTextFrom } from '../data/clipboardClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  stopWorkspace,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { ToastInput } from '../types/toast';
import type { UsageReport, UsageWorkspace } from '../types/usage';
import type {
  Workspace,
  WorkspaceSizeOption,
  WorkspaceStatus,
} from '../types/workspace';
import { ToastContext } from './useToastContext';
import {
  useWorkspaceDetail,
  type WorkspaceDetailHandle,
} from './useWorkspaceDetail';
import { useWorkspacePolling } from './useWorkspacePolling';
import { WorkspacePollingContext } from './useWorkspacePollingContext';
import { WorkspacePricesContext } from './useWorkspacePricesContext';
import { WorkspaceSizesContext } from './useWorkspaceSizesContext';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  stopWorkspace: vi.fn(),
  startWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
}));
vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/clipboardClient', () => ({
  writeClipboardText: vi.fn(),
  writeClipboardTextFrom: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const getMock = vi.mocked(getWorkspace);
const stopMock = vi.mocked(stopWorkspace);
const deleteMock = vi.mocked(deleteWorkspace);
const usageMock = vi.mocked(getUsage);
const writeFromMock = vi.mocked(writeClipboardTextFrom);
const readMock = vi.mocked(sessionRepository.read);
const toastShow = vi.fn<(input: ToastInput) => void>();

function ws(
  name: string,
  status: WorkspaceStatus = 'running',
  createdAt = '2026-12-10T05:00:00.000Z',
): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: 'http://lab.example/',
    createdAt: new Date(createdAt),
  };
}

function usageItem(firstDate: string, amount: string): UsageWorkspace {
  return { name: 'lab1', firstDate, lastDate: firstDate, usageMs: 1, amount };
}

function report(workspaces: UsageWorkspace[]): UsageReport {
  return {
    month: { year: 2026, month: 12 },
    total: { usageMs: 0, amount: '0.00' },
    days: [],
    workspaces,
  };
}

const small: WorkspaceSizeOption = {
  size: 'small',
  cpuMillicores: 500,
  memoryBytes: 1024 ** 3,
  storageBytes: 5 * 1024 ** 3,
  pricePerHour: 100,
};

let handle: WorkspaceDetailHandle;
let listLocation: { state: unknown } | null = null;

/** 상세 화면 대신: hook을 부르고 제목·`⋯` 버튼 요소를 붙인다. */
function DetailProbe(): ReactElement {
  const view = useWorkspaceDetail();
  useEffect(() => {
    handle = view;
  });
  return (
    <section>
      <h1 ref={view.titleRef} tabIndex={-1}>
        제목
      </h1>
      <button type="button" ref={view.registerMenu}>
        메뉴
      </button>
    </section>
  );
}

function ListProbe(): ReactElement {
  const location = useLocation();
  useEffect(() => {
    listLocation = { state: location.state };
  });
  return <p>목록 화면</p>;
}

/** 레이아웃처럼 폴링·단가·사양·토스트 Context를 준다. */
function Layout({ children }: { children: ReactElement }): ReactElement {
  const polling = useWorkspacePolling();
  return (
    <ToastContext value={{ show: toastShow, dismiss: vi.fn() }}>
      <WorkspacePollingContext value={polling}>
        <WorkspacePricesContext value={new Map([['small', 100]])}>
          <WorkspaceSizesContext value={new Map([['small', small]])}>
            {children}
          </WorkspaceSizesContext>
        </WorkspacePricesContext>
      </WorkspacePollingContext>
    </ToastContext>
  );
}

function renderDetail(path = '/workspaces/lab1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Layout>
        <Routes>
          <Route path="/workspaces/:name" element={<DetailProbe />} />
          <Route path="/" element={<ListProbe />} />
        </Routes>
      </Layout>
    </MemoryRouter>,
  );
}

async function flush(): Promise<void> {
  await act(async () => {});
}

beforeEach(() => {
  listLocation = null;
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
  listMock.mockResolvedValue([ws('lab1')]);
  usageMock.mockResolvedValue(report([]));
});
afterEach(() => {
  vi.clearAllMocks();
  for (const mock of [listMock, getMock, stopMock, deleteMock, usageMock]) {
    mock.mockReset();
  }
});

describe('화면 상태', () => {
  it('불러오는 중 → 상세(보기 값과 이번 달 사용)', async () => {
    usageMock.mockResolvedValue(report([usageItem('2026-12-10', '3.00')]));
    renderDetail();
    expect(handle.screen).toEqual({ kind: 'loading' });
    await flush();
    expect(handle.name).toBe('lab1');
    expect(handle.screen).toMatchObject({
      kind: 'detail',
      view: {
        name: 'lab1',
        status: 'running',
        price: { kind: 'perHour', price: 100 },
        spec: { cpu: { value: '0.5', unit: 'vCPU' } },
        canCopyToken: true,
      },
      usage: {
        status: 'ready',
        selection: { kind: 'one', amount: '3.00' },
      },
    });
  });

  it('이번 달 사용은 불러오는 중·실패도 그대로 보인다', async () => {
    usageMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    renderDetail();
    await flush();
    expect(handle.screen).toMatchObject({
      kind: 'detail',
      usage: { status: 'failed', error: ErrorCode.NETWORK_ERROR },
    });
    usageMock.mockResolvedValue(report([]));
    act(() => handle.retryUsage());
    expect(handle.screen).toMatchObject({ usage: { status: 'loading' } });
    await flush();
    expect(handle.screen).toMatchObject({
      usage: { status: 'ready', selection: { kind: 'none' } },
    });
  });

  it('목록에 없는 이름이면 찾을 수 없음', async () => {
    renderDetail('/workspaces/nope');
    await flush();
    expect(handle.screen).toEqual({ kind: 'notFound' });
  });

  it('처음 불러오기 실패면 failed, retry는 제목에 초점을 주고 다시 부른다', async () => {
    listMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    renderDetail();
    await flush();
    expect(handle.screen).toEqual({
      kind: 'failed',
      error: ErrorCode.NETWORK_ERROR,
    });
    act(() => handle.retry());
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: '제목' }),
    );
    await flush();
    expect(handle.screen.kind).toBe('detail');
  });

  it('보고 있던 항목이 사라지면 찾을 수 없음이 되고, 초점을 잃었으면 제목으로', async () => {
    vi.useFakeTimers();
    try {
      renderDetail();
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(handle.screen.kind).toBe('detail');
      listMock.mockResolvedValue([]);
      (document.activeElement as HTMLElement | null)?.blur();
      // 다음 폴링(멈춘 상태 30초)에서 항목이 사라진다.
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(handle.screen).toEqual({ kind: 'notFound' });
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: '제목' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('갱신·다시 만듦', () => {
  it('갱신 실패를 알리고, 같은 이름을 다시 만들면 새 created_at으로 이번 달 항목을 다시 고른다', async () => {
    vi.useFakeTimers();
    try {
      usageMock.mockResolvedValue(
        report([
          usageItem('2026-12-10', '3.00'),
          usageItem('2026-12-12', '7.00'),
        ]),
      );
      renderDetail();
      await act(() => vi.advanceTimersByTimeAsync(0));
      // 12-10에 만든 것: 두 항목 모두 그날 이후라 구분하지 못한다.
      expect(handle.screen).toMatchObject({
        usage: { selection: { kind: 'ambiguous' } },
      });

      listMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(handle.refreshFailed).toBe(true);
      expect(handle.screen.kind).toBe('detail');

      // 12-12에 다시 만든 것으로 바뀌면 12-12 항목 하나만 고른다(요청은 다시 보내지 않는다).
      listMock.mockResolvedValue([
        ws('lab1', 'running', '2026-12-12T01:00:00.000Z'),
      ]);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(handle.refreshFailed).toBe(false);
      expect(handle.screen).toMatchObject({
        usage: { selection: { kind: 'one', amount: '7.00' } },
      });
      expect(usageMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('동작', () => {
  it('중지를 시작하면 제목에 초점을 준다', async () => {
    stopMock.mockReturnValue(new Promise(() => {}));
    renderDetail();
    await flush();
    act(() => handle.stop());
    expect(stopMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1' }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: '제목' }),
    );
    expect(handle.screen).toMatchObject({
      view: { canCopyToken: false },
    });
  });

  it('토큰 복사는 이 이름으로, 복사 중에는 토큰 복사만 꺼진다', async () => {
    getMock.mockReturnValue(new Promise(() => {}));
    writeFromMock.mockImplementation(async (text) => {
      await text();
    });
    renderDetail();
    await flush();
    act(() => handle.copyToken());
    expect(getMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1' }),
    );
    expect(handle.screen).toMatchObject({
      view: {
        canCopyToken: false,
        actions: { primary: { availability: 'enabled' } },
      },
    });
  });
});

describe('삭제', () => {
  it('모달 대상은 지금 목록에서 계산하고, 취소하면 ⋯ 버튼으로 초점', async () => {
    renderDetail();
    await flush();
    act(() => handle.requestDelete());
    expect(handle.deleteTarget).toEqual({
      name: 'lab1',
      size: 'small',
      canDelete: true,
    });
    act(() => handle.cancelDelete());
    expect(handle.deleteTarget).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: '메뉴' }),
    );
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('삭제가 받아들여지면 토스트 없이 목록으로 replace하고 state에 이름을 싣는다', async () => {
    deleteMock.mockResolvedValue(undefined);
    renderDetail();
    await flush();
    act(() => handle.requestDelete());
    act(() => handle.confirmDelete());
    expect(deleteMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1' }),
    );
    await flush();
    expect(screen.getByText('목록 화면')).toBeInTheDocument();
    expect(listLocation).toEqual({ state: { deletedWorkspace: 'lab1' } });
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('삭제를 확인해 시작되면 모달이 닫힌 뒤 제목으로 초점', async () => {
    deleteMock.mockReturnValue(new Promise(() => {}));
    renderDetail();
    await flush();
    act(() => handle.requestDelete());
    act(() => handle.confirmDelete());
    expect(handle.deleteTarget).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: '제목' }),
    );
  });

  it('삭제가 시작되지 않으면(처리 중) ⋯ 버튼으로 초점', async () => {
    stopMock.mockReturnValue(new Promise(() => {}));
    renderDetail();
    await flush();
    act(() => handle.stop());
    act(() => handle.requestDelete());
    expect(handle.deleteTarget?.canDelete).toBe(false);
    act(() => handle.confirmDelete());
    expect(deleteMock).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: '메뉴' }),
    );
  });

  it('모달이 열린 채 항목이 사라지면 닫고 제목으로 초점', async () => {
    vi.useFakeTimers();
    try {
      renderDetail();
      await act(() => vi.advanceTimersByTimeAsync(0));
      act(() => handle.requestDelete());
      expect(handle.deleteTarget).not.toBeNull();
      listMock.mockResolvedValue([]);
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(handle.deleteTarget).toBeNull();
      expect(handle.screen).toEqual({ kind: 'notFound' });
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: '제목' }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('삭제가 실패하면 상세에 남아 실패 토스트', async () => {
    deleteMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    renderDetail();
    await flush();
    act(() => handle.requestDelete());
    act(() => handle.confirmDelete());
    await flush();
    expect(listLocation).toBeNull();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: 'lab1:delete', tone: 'error' }),
    );
  });
});

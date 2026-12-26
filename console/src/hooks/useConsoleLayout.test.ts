import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMe } from '../data/authRepository';
import { getQuota } from '../data/quotaRepository';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  listWorkspaces,
  listWorkspaceSizes,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { Toast } from '../types/toast';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { useConsoleLayout } from './useConsoleLayout';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  listWorkspaceSizes: vi.fn(),
}));
vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/authRepository', () => ({ getMe: vi.fn() }));
vi.mock('../data/quotaRepository', () => ({ getQuota: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const sizesMock = vi.mocked(listWorkspaceSizes);
const usageMock = vi.mocked(getUsage);
const meMock = vi.mocked(getMe);
const quotaMock = vi.mocked(getQuota);
const QUOTA = {
  workspaces: { used: 3, limit: 10 },
  cpuMillicores: { used: 1000, limit: 2000 },
  memoryBytes: { used: 2 * 1024 ** 3, limit: 4 * 1024 ** 3 },
};
const readMock = vi.mocked(sessionRepository.read);

function ws(name: string, status: WorkspaceStatus, size = 'small'): Workspace {
  return {
    name,
    type: 'notebook',
    size,
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

async function flush(): Promise<void> {
  await act(async () => {});
}

beforeEach(() => {
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
  meMock.mockResolvedValue({ id: 'u1', email: 'me@example.com' });
  quotaMock.mockResolvedValue(QUOTA);
  usageMock.mockResolvedValue({
    month: { year: 2026, month: 12 },
    total: { usageMs: 0, amount: '10.00' },
    days: [],
    workspaces: [],
  });
  sizesMock.mockResolvedValue({
    defaultSize: 'small',
    items: [
      {
        size: 'small',
        cpuMillicores: 500,
        memoryBytes: 1,
        storageBytes: 1,
        pricePerHour: 100,
      },
      {
        size: 'medium',
        cpuMillicores: 1000,
        memoryBytes: 1,
        storageBytes: 1,
        pricePerHour: 200,
      },
    ],
  });
});
afterEach(() => {
  vi.clearAllMocks();
  for (const mock of [listMock, sizesMock, usageMock, meMock, quotaMock]) {
    mock.mockReset();
  }
});

describe('useConsoleLayout', () => {
  it('목록과 단가로 요약을 계산하고, 내 정보·이번 달 금액을 함께 준다', async () => {
    listMock.mockResolvedValue([
      ws('a', 'running', 'small'),
      ws('b', 'running', 'medium'),
      ws('c', 'stopped'),
    ]);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    expect(result.current.summary).toEqual({
      total: 3,
      running: 2,
      pricePerHour: 300,
    });
    expect(result.current.polling.state.load).toBe('ready');
    expect(result.current.user.state).toEqual({
      status: 'ready',
      user: { id: 'u1', email: 'me@example.com' },
    });
    expect(result.current.monthlyTotal?.amount).toBe('10.00');
  });

  it('쿼터를 불러와 준다', async () => {
    listMock.mockResolvedValue([]);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    expect(quotaMock).toHaveBeenCalled();
    expect(result.current.quota.state).toEqual({
      status: 'ready',
      quota: QUOTA,
    });
  });

  it('크기 목록이 실패하면 실행 중이 있을 때 요금은 null이다', async () => {
    sizesMock.mockReset();
    sizesMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    listMock.mockResolvedValue([ws('a', 'running')]);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    expect(result.current.summary).toEqual({
      total: 1,
      running: 1,
      pricePerHour: null,
    });
  });

  it('요약 "다시 시도"는 초점을 제목으로 옮기고 목록 처음 불러오기를 다시 한다', async () => {
    listMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue([]);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    expect(result.current.polling.state.load).toBe('failed');

    const title = document.createElement('h2');
    title.tabIndex = -1;
    document.body.append(title);
    result.current.summaryTitleRef.current = title;
    act(() => result.current.retrySummary());
    expect(document.activeElement).toBe(title);
    await flush();
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(result.current.polling.state.load).toBe('ready');
    title.remove();
  });

  it('단가와 토스트를 준다. 토스트 api는 토스트가 바뀌어도 같다', async () => {
    listMock.mockResolvedValue([]);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    expect(result.current.prices).toEqual(
      new Map([
        ['small', 100],
        ['medium', 200],
      ]),
    );
    expect(result.current.sizes?.get('medium')?.pricePerHour).toBe(200);
    const api = result.current.toasts.api;
    act(() =>
      api.show({
        key: 'a',
        tone: 'error',
        title: '문구',
        detail: null,
        action: null,
      }),
    );
    expect(result.current.toasts.toasts).toHaveLength(1);
    expect(result.current.toasts.api).toBe(api);
  });

  describe('토스트 버튼', () => {
    function setup() {
      listMock.mockResolvedValue([]);
      const { wrapper } = createNavigationHarness();
      const view = renderHook(() => useConsoleLayout(), { wrapper });
      const main = document.createElement('main');
      const title = document.createElement('h1');
      title.tabIndex = -1;
      main.append(title);
      document.body.append(main);
      view.result.current.mainRef.current = main;
      const run = vi.fn(() => document.activeElement);
      const show = (navigates: boolean): Toast => {
        act(() =>
          view.result.current.toasts.api.show({
            key: 'lab1:stop',
            tone: 'error',
            title: '실패',
            detail: null,
            action: { label: '다시 시도', ariaLabel: 'x', navigates, run },
          }),
        );
        return view.result.current.toasts.toasts[0];
      };
      return { ...view, title, run, show, cleanup: () => main.remove() };
    }

    it('닫기는 초점을 화면 제목으로 옮기고 닫는다', () => {
      const { result, title, show, cleanup } = setup();
      const toast = show(false);
      act(() => result.current.dismissToast(toast));
      expect(document.activeElement).toBe(title);
      expect(result.current.toasts.toasts).toEqual([]);
      cleanup();
    });

    it('화면을 옮기지 않는 다음 동작은 제목에 초점을 준 뒤 닫고 run을 부른다', () => {
      const { result, title, run, show, cleanup } = setup();
      const toast = show(false);
      act(() => result.current.runToastAction(toast));
      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.results[0].value).toBe(title);
      expect(result.current.toasts.toasts).toEqual([]);
      cleanup();
    });

    it('제목이 없으면 본문으로 초점을 준다', () => {
      const { result, title, show, cleanup } = setup();
      const main = result.current.mainRef.current;
      main?.setAttribute('tabindex', '-1');
      title.remove();
      const toast = show(false);
      act(() => result.current.dismissToast(toast));
      expect(document.activeElement).toBe(main);
      cleanup();
    });

    it('화면을 옮기는 다음 동작(사용량 보기)은 제목에 초점을 주지 않는다', () => {
      const { result, title, run, show, cleanup } = setup();
      const toast = show(true);
      act(() => result.current.runToastAction(toast));
      expect(run).toHaveBeenCalledTimes(1);
      expect(document.activeElement).not.toBe(title);
      cleanup();
    });
  });

  it('경로를 옮겨도 목록은 다시 부르지 않고 이번 달 금액만 다시 부른다', async () => {
    listMock.mockResolvedValue([]);
    const { wrapper, go } = createNavigationHarness();
    renderHook(() => useConsoleLayout(), { wrapper });
    await flush();
    go('/usage');
    await flush();
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(usageMock).toHaveBeenCalledTimes(2);
    expect(sizesMock).toHaveBeenCalledTimes(1);
    expect(meMock).toHaveBeenCalledTimes(1);
  });

  describe('계정 메뉴 "사용량 보기"(037)', () => {
    beforeEach(() => {
      listMock.mockResolvedValue([]);
    });

    it('다른 화면에서는 /usage로 옮기고 뒤로 가면 돌아온다', async () => {
      const harness = createNavigationHarness('/');
      const { result } = renderHook(() => useConsoleLayout(), {
        wrapper: harness.wrapper,
      });
      await flush();
      act(() => result.current.showUsage());
      expect(harness.location().path).toBe('/usage');
      harness.go(-1);
      expect(harness.location().path).toBe('/');
    });

    it('이미 /usage면 기록을 늘리지 않는다(뒤로 가면 전 화면)', async () => {
      const harness = createNavigationHarness('/');
      const { result } = renderHook(() => useConsoleLayout(), {
        wrapper: harness.wrapper,
      });
      await flush();
      harness.go('/usage');
      act(() => result.current.showUsage());
      expect(harness.location().path).toBe('/usage');
      harness.go(-1);
      expect(harness.location().path).toBe('/');
    });

    it('지난 달(/usage?month=…)에서는 이번 달 /usage로 옮긴다', async () => {
      const harness = createNavigationHarness('/usage?month=2026-11');
      const { result } = renderHook(() => useConsoleLayout(), {
        wrapper: harness.wrapper,
      });
      await flush();
      act(() => result.current.showUsage());
      expect(harness.location().path).toBe('/usage');
      harness.go(-1);
      expect(harness.location().path).toBe('/usage?month=2026-11');
    });
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMe } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  listWorkspaces,
  listWorkspaceSizes,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { useConsoleLayout } from './useConsoleLayout';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  listWorkspaceSizes: vi.fn(),
}));
vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/authRepository', () => ({ getMe: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const sizesMock = vi.mocked(listWorkspaceSizes);
const usageMock = vi.mocked(getUsage);
const meMock = vi.mocked(getMe);
const readMock = vi.mocked(sessionRepository.read);

function ws(name: string, status: WorkspaceStatus, size = 'small'): Workspace {
  return {
    name,
    type: 'notebook',
    size,
    desiredState: 'running',
    status,
    reason: null,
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
  for (const mock of [listMock, sizesMock, usageMock, meMock]) {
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
});

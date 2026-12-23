import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaceSizes } from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { WorkspaceSizeList } from '../types/workspace';
import { useWorkspaceSizes } from './useWorkspaceSizes';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaceSizes: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const sizesMock = vi.mocked(listWorkspaceSizes);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const list: WorkspaceSizeList = {
  defaultSize: 'small',
  items: [
    {
      size: 'small',
      cpuMillicores: 500,
      memoryBytes: 1,
      storageBytes: 1,
      pricePerHour: 100,
    },
  ],
};

async function flush(): Promise<void> {
  await act(async () => {});
}

beforeEach(() => {
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
});
afterEach(() => {
  vi.clearAllMocks();
  sizesMock.mockReset();
});

describe('useWorkspaceSizes', () => {
  it('처음 부르고, 성공하면 크기별 단가를 돌려준다', async () => {
    sizesMock.mockResolvedValue(list);
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useWorkspaceSizes(), { wrapper });
    expect(result.current).toBeNull();
    await flush();
    expect(sizesMock).toHaveBeenCalledWith({
      token: 'tok',
      signal: expect.any(AbortSignal),
    });
    expect(result.current?.get('small')?.pricePerHour).toBe(100);
  });

  it('성공한 뒤에는 경로가 바뀌어도 다시 부르지 않는다', async () => {
    sizesMock.mockResolvedValue(list);
    const { wrapper, go } = createNavigationHarness();
    renderHook(() => useWorkspaceSizes(), { wrapper });
    await flush();
    go('/usage');
    await flush();
    expect(sizesMock).toHaveBeenCalledTimes(1);
  });

  it('실패하면 null이고, 경로가 바뀔 때 다시 부른다. 쿼리만 바뀌면 부르지 않는다', async () => {
    sizesMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue(list);
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useWorkspaceSizes(), { wrapper });
    await flush();
    expect(result.current).toBeNull();

    go('/?x=1');
    await flush();
    expect(sizesMock).toHaveBeenCalledTimes(1);

    go('/usage');
    await flush();
    expect(sizesMock).toHaveBeenCalledTimes(2);
    expect(result.current?.get('small')?.pricePerHour).toBe(100);
  });

  it('401이면 토큰을 지우고 로그인 화면으로 간다', async () => {
    sizesMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { wrapper, location } = createNavigationHarness();
    renderHook(() => useWorkspaceSizes(), { wrapper });
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    const { wrapper, location } = createNavigationHarness();
    renderHook(() => useWorkspaceSizes(), { wrapper });
    await flush();
    expect(sizesMock).not.toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('언마운트하면 진행 중인 요청을 취소한다', () => {
    sizesMock.mockReturnValue(new Promise(() => {}));
    const { wrapper } = createNavigationHarness();
    const { unmount } = renderHook(() => useWorkspaceSizes(), { wrapper });
    const signal = sizesMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

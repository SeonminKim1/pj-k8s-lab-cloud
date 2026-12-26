import { act, renderHook } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  writeClipboardText,
  writeClipboardTextFrom,
} from '../data/clipboardClient';
import { sessionRepository } from '../data/sessionRepository';
import { getWorkspace } from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { initialWorkspacePollingState } from '../lib/workspacePollingReducer';
import { createNavigationHarness } from '../test/navigationHarness';
import type { ToastInput } from '../types/toast';
import type { WorkspaceDetail } from '../types/workspace';
import { ToastContext } from './useToastContext';
import { useWorkspaceCopy } from './useWorkspaceCopy';
import type { WorkspacePollingHandle } from './useWorkspacePolling';
import { WorkspacePollingContext } from './useWorkspacePollingContext';

vi.mock('../data/clipboardClient', () => ({
  writeClipboardText: vi.fn(),
  writeClipboardTextFrom: vi.fn(),
}));
vi.mock('../data/workspaceRepository', () => ({ getWorkspace: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const writeTextMock = vi.mocked(writeClipboardText);
const writeFromMock = vi.mocked(writeClipboardTextFrom);
const getMock = vi.mocked(getWorkspace);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const toastShow = vi.fn<(input: ToastInput) => void>();
const refreshNow = vi.fn<() => Promise<void>>();
const polling: WorkspacePollingHandle = {
  state: initialWorkspacePollingState,
  nextRefresh: null,
  retry: vi.fn(),
  reload: vi.fn(),
  refreshNow,
};

/** 클립보드에 실제로 쓰인 글자. */
let written: string[] = [];

function detail(token: string | null): WorkspaceDetail {
  return {
    name: 'lab1',
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status: 'running',
    reason: null,
    stopReason: null,
    url: 'http://lab.example/',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    token,
  };
}

function renderCopy({ strict = false }: { strict?: boolean } = {}) {
  const harness = createNavigationHarness('/workspaces/lab1');
  function wrapper({ children }: { children: ReactNode }): ReactNode {
    const tree = harness.wrapper({
      children: createElement(
        ToastContext,
        { value: { show: toastShow, dismiss: vi.fn() } },
        createElement(WorkspacePollingContext, { value: polling }, children),
      ),
    });
    return strict ? createElement(StrictMode, null, tree) : tree;
  }
  const view = renderHook(() => useWorkspaceCopy(), { wrapper });
  return { ...view, location: harness.location };
}

async function flush(): Promise<void> {
  await act(async () => {});
}

beforeEach(() => {
  written = [];
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
  refreshNow.mockResolvedValue(undefined);
  writeTextMock.mockImplementation(async (text) => {
    written.push(text);
  });
  // 실제 래퍼처럼 Promise가 거절되면 쓰지 않고 그 에러를 던진다.
  writeFromMock.mockImplementation(async (text) => {
    written.push(await text());
  });
});
afterEach(() => {
  vi.clearAllMocks();
  getMock.mockReset();
});

describe('copyUrl', () => {
  it('URL을 쓰고 성공 토스트', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    expect(written).toEqual(['http://lab.example/']);
    expect(toastShow).toHaveBeenLastCalledWith({
      key: 'lab1:copyUrl',
      tone: 'info',
      title: 'lab1 접속 URL을 복사했어요',
      detail: null,
      action: null,
    });
  });

  it('막히면 실패 토스트', async () => {
    writeTextMock.mockRejectedValue(
      new AppError(ErrorCode.CLIPBOARD_WRITE_FAILED),
    );
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: 'error',
        title: 'lab1 접속 URL 복사에 실패했어요',
        detail: '브라우저가 클립보드 쓰기를 막았어요.',
        action: null,
      }),
    );
  });
});

describe('copyToken', () => {
  it('상세를 불러 토큰을 쓰고, 토스트에 토큰을 싣지 않는다', async () => {
    getMock.mockResolvedValue(detail('secret-token'));
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    // 클릭 안에서 바로 클립보드 쓰기를 시작한다(Safari).
    expect(writeFromMock).toHaveBeenCalledTimes(1);
    expect(result.current.copyingToken).toBe(true);
    await flush();
    expect(getMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab1', token: 'tok' }),
    );
    expect(written).toEqual(['secret-token']);
    expect(result.current.copyingToken).toBe(false);
    const toast = toastShow.mock.calls.at(-1)?.[0];
    expect(toast).toEqual({
      key: 'lab1:copyToken',
      tone: 'info',
      title: 'lab1 토큰을 복사했어요',
      detail: '다른 사람과 공유하지 마세요.',
      action: null,
    });
    expect(JSON.stringify(toastShow.mock.calls)).not.toContain('secret-token');
  });

  it('토큰이 null이면 클립보드에 쓰지 않고 준비 안 됨 토스트', async () => {
    getMock.mockResolvedValue(detail(null));
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(written).toEqual([]);
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        key: 'lab1:copyToken',
        tone: 'error',
        title: 'lab1 토큰 복사에 실패했어요',
        detail: ErrorCode.WORKSPACE_TOKEN_NOT_READY.message,
      }),
    );
  });

  it('404면 실패 토스트 후 목록을 다시 부른다', async () => {
    getMock.mockRejectedValue(new AppError(ErrorCode.WORKSPACE_NOT_FOUND));
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        title: 'lab1 토큰 복사에 실패했어요',
        detail: ErrorCode.WORKSPACE_NOT_FOUND.message,
      }),
    );
    expect(refreshNow).toHaveBeenCalledTimes(1);
  });

  it('네트워크 실패는 다시 시도 없는 실패 토스트', async () => {
    getMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({ tone: 'error', action: null }),
    );
    expect(refreshNow).not.toHaveBeenCalled();
    expect(result.current.copyingToken).toBe(false);
  });

  it('클립보드에 쓸 수 없으면(래퍼가 부르지 않음) 상세를 부르지 않고 실패 토스트', async () => {
    writeFromMock.mockRejectedValue(
      new AppError(ErrorCode.CLIPBOARD_WRITE_FAILED),
    );
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(getMock).not.toHaveBeenCalled();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: 'error',
        title: 'lab1 토큰 복사에 실패했어요',
        detail: '브라우저가 클립보드 쓰기를 막았어요.',
      }),
    );
    expect(result.current.copyingToken).toBe(false);
  });

  it('401이면 토스트 없이 로그인 화면으로 간다', async () => {
    getMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { result, location } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(toastShow).not.toHaveBeenCalled();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    const { result, location } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(getMock).not.toHaveBeenCalled();
    expect(writeFromMock).not.toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('StrictMode의 두 번째 마운트 뒤에도 복사한다', async () => {
    getMock.mockResolvedValue(detail('t'));
    const { result } = renderCopy({ strict: true });
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(written).toEqual(['t']);
    expect(result.current.copyingToken).toBe(false);
  });

  it('복사 중 연타는 무시한다', async () => {
    getMock.mockResolvedValue(detail('t'));
    const { result } = renderCopy();
    act(() => {
      result.current.copyToken('lab1');
      result.current.copyToken('lab1');
    });
    await flush();
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it('언마운트하면 요청을 취소하고 토스트를 띄우지 않는다', async () => {
    getMock.mockImplementation(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    writeFromMock.mockImplementation(async (text) => {
      written.push(await text());
    });
    const { result, unmount } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    const signal = getMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
    await flush();
    expect(written).toEqual([]);
    expect(toastShow).not.toHaveBeenCalled();
  });
});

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

/** 가짜 타이머를 `ms`만큼 돌린다(그 사이 풀린 Promise도 처리). */
async function tick(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  // 복사됨·문장 타이머만 가짜로 돌린다(Promise는 그대로).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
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
  vi.useRealTimers();
  vi.clearAllMocks();
  getMock.mockReset();
});

describe('copyUrl', () => {
  it('URL을 쓰고 토스트 없이 복사됨과 읽기 문장(053)', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    expect(written).toEqual(['http://lab.example/']);
    expect(toastShow).not.toHaveBeenCalled();
    expect(result.current.copied).toEqual({ url: true, token: false });
    // 문장은 다음 틱에 채운다.
    await tick(0);
    expect(result.current.announcement).toBe('lab1 접속 URL을 복사했어요');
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
  it('상세를 불러 토큰을 쓰고, 토스트 없이 복사됨(문장에 토큰 원문 없음)', async () => {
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
    expect(toastShow).not.toHaveBeenCalled();
    expect(result.current.copied).toEqual({ url: false, token: true });
    await tick(0);
    expect(result.current.announcement).toBe('lab1 토큰을 복사했어요');
    expect(result.current.announcement).not.toContain('secret-token');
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

describe('복사됨과 읽기 문장(053)', () => {
  it('2초 뒤 복사됨과 문장을 지운다', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(1999);
    expect(result.current.copied.url).toBe(true);
    expect(result.current.announcement).not.toBeNull();
    await tick(1);
    expect(result.current.copied.url).toBe(false);
    expect(result.current.announcement).toBeNull();
  });

  it('복사됨인 동안 다시 누르면 2초를 새로 센다', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(1500);
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(1999);
    expect(result.current.copied.url).toBe(true);
    await tick(1);
    expect(result.current.copied.url).toBe(false);
  });

  it('같은 대상을 연달아 복사하면 문장을 비운 뒤 같은 문장으로 다시 채운다', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(0);
    expect(result.current.announcement).toBe('lab1 접속 URL을 복사했어요');
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    expect(result.current.announcement).toBeNull();
    await tick(0);
    expect(result.current.announcement).toBe('lab1 접속 URL을 복사했어요');
  });

  it('URL 복사 뒤 토큰을 복사하면 URL 타이머가 토큰 문장을 지우지 않는다', async () => {
    getMock.mockResolvedValue(detail('t'));
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(1500);
    act(() => result.current.copyToken('lab1'));
    await flush();
    await tick(0);
    expect(result.current.copied).toEqual({ url: true, token: true });
    expect(result.current.announcement).toBe('lab1 토큰을 복사했어요');
    await tick(600);
    // URL은 처음 복사에서 2초가 지났고, 문장은 마지막 성공(토큰)에서 센다.
    expect(result.current.copied).toEqual({ url: false, token: true });
    expect(result.current.announcement).toBe('lab1 토큰을 복사했어요');
  });

  it('복사됨인 동안 다시 누른 복사가 실패하면 복사됨과 그 문장을 지우고 실패 토스트', async () => {
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(0);
    writeTextMock.mockRejectedValueOnce(
      new AppError(ErrorCode.CLIPBOARD_WRITE_FAILED),
    );
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(0);
    expect(result.current.copied.url).toBe(false);
    expect(result.current.announcement).toBeNull();
    expect(toastShow).toHaveBeenLastCalledWith(
      expect.objectContaining({ tone: 'error' }),
    );
  });

  it('다른 대상의 실패는 문장을 지우지 않는다', async () => {
    getMock.mockResolvedValue(detail(null));
    const { result } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    await tick(0);
    act(() => result.current.copyToken('lab1'));
    await flush();
    expect(result.current.copied).toEqual({ url: true, token: false });
    expect(result.current.announcement).toBe('lab1 접속 URL을 복사했어요');
  });

  it('토큰이 복사됨일 때 다시 누르면 바로 복사됨과 지난 문장을 끄고 복사 중이 된다', async () => {
    getMock.mockResolvedValue(detail('t'));
    const { result } = renderCopy();
    act(() => result.current.copyToken('lab1'));
    await flush();
    await tick(0);
    expect(result.current.copied.token).toBe(true);
    expect(result.current.announcement).toBe('lab1 토큰을 복사했어요');
    getMock.mockReturnValue(new Promise(() => {}));
    act(() => result.current.copyToken('lab1'));
    expect(result.current.copyingToken).toBe(true);
    expect(result.current.copied.token).toBe(false);
    expect(result.current.announcement).toBeNull();
  });

  it('언마운트하면 타이머를 모두 지운다', async () => {
    const { result, unmount } = renderCopy();
    act(() => result.current.copyUrl('lab1', 'http://lab.example/'));
    await flush();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

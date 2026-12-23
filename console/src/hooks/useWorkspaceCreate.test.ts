import { act, renderHook } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import {
  createWorkspace,
  listWorkspaceSizes,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { WorkspaceSizeList } from '../types/workspace';
import {
  useWorkspaceCreate,
  type WorkspaceCreateOptions,
} from './useWorkspaceCreate';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaceSizes: vi.fn(),
  createWorkspace: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const sizesMock = vi.mocked(listWorkspaceSizes);
const createMock = vi.mocked(createWorkspace);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const sizes: WorkspaceSizeList = {
  items: [
    {
      size: 'small',
      cpuMillicores: 500,
      memoryBytes: 1024 ** 3,
      storageBytes: 5 * 1024 ** 3,
      pricePerHour: 100,
    },
    {
      size: 'medium',
      cpuMillicores: 1000,
      memoryBytes: 2 * 1024 ** 3,
      storageBytes: 10 * 1024 ** 3,
      pricePerHour: 200,
    },
  ],
  defaultSize: 'small',
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 로그인 화면에 도착했는지 기록한다. */
const onLogin = vi.fn<(state: unknown) => void>();
function LoginProbe(): null {
  const location = useLocation();
  useEffect(() => onLogin(location.state), [location.state]);
  return null;
}

function wrapper({ children }: { children: ReactNode }): ReactNode {
  return createElement(
    MemoryRouter,
    { initialEntries: ['/'] },
    createElement(
      Routes,
      null,
      createElement(Route, { path: '/', element: children }),
      createElement(Route, {
        path: '/login',
        element: createElement(LoginProbe),
      }),
    ),
  );
}

let options: WorkspaceCreateOptions;

function renderCreate(reactStrictMode = false) {
  return renderHook(() => useWorkspaceCreate(options), {
    wrapper,
    reactStrictMode,
  });
}

/** 응답이 끝난 promise를 반영한다. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

/** 크기가 준비되고 이름을 쓴 상태로 시작한다. */
async function renderReady(name = 'lab1') {
  sizesMock.mockResolvedValue(sizes);
  const view = renderCreate();
  await flush();
  act(() => view.result.current.editName(name));
  return view;
}

function signalOfSizes(call: number): AbortSignal {
  const signal = sizesMock.mock.calls[call]?.[0].signal;
  if (signal === undefined) throw new Error('signal 없음');
  return signal;
}

function signalOfCreate(call: number): AbortSignal {
  const signal = createMock.mock.calls[call]?.[0].signal;
  if (signal === undefined) throw new Error('signal 없음');
  return signal;
}

beforeEach(() => {
  options = { onCreated: vi.fn(), onResultUnknown: vi.fn() };
  readMock.mockReturnValue({
    accessToken: 'tok',
    expiresAt: Date.now() + 3_600_000,
  });
});

afterEach(() => {
  vi.clearAllMocks();
  sizesMock.mockReset();
  createMock.mockReset();
});

describe('크기 불러오기', () => {
  it('마운트 때 부르고, 받으면 기본 크기를 고른다', async () => {
    sizesMock.mockResolvedValue(sizes);
    const { result } = renderCreate();
    expect(result.current.state.sizes.status).toBe('loading');
    expect(sizesMock).toHaveBeenCalledWith({
      token: 'tok',
      signal: expect.any(AbortSignal),
    });
    await flush();
    expect(result.current.state.sizes).toEqual({
      status: 'ready',
      options: sizes.items,
      selected: 'small',
    });
  });

  it('실패하면 실패 상태이고, 다시 시도가 성공하면 고를 수 있다', async () => {
    sizesMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderCreate();
    await flush();
    expect(result.current.state.sizes).toEqual({
      status: 'failed',
      error: ErrorCode.NETWORK_ERROR,
    });

    sizesMock.mockResolvedValueOnce(sizes);
    act(() => result.current.retrySizes());
    expect(result.current.state.sizes.status).toBe('loading');
    await flush();
    expect(result.current.state.sizes.status).toBe('ready');
    expect(sizesMock).toHaveBeenCalledTimes(2);
  });

  it('예상 못 한 에러는 UNKNOWN_ERROR', async () => {
    sizesMock.mockRejectedValueOnce(new Error('boom'));
    const { result } = renderCreate();
    await flush();
    expect(result.current.state.sizes).toEqual({
      status: 'failed',
      error: ErrorCode.UNKNOWN_ERROR,
    });
  });

  it('실패 상태가 아니면 다시 시도는 요청하지 않는다', async () => {
    sizesMock.mockResolvedValue(sizes);
    const { result } = renderCreate();
    act(() => result.current.retrySizes());
    await flush();
    act(() => result.current.retrySizes());
    expect(sizesMock).toHaveBeenCalledTimes(1);
  });

  it('401이면 토큰을 지우고 로그인 화면으로 간다', async () => {
    sizesMock.mockRejectedValueOnce(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderCreate();
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    renderCreate();
    await flush();
    expect(sizesMock).not.toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });

  it('언마운트 뒤 늦게 온 응답은 버리고 콜백도 부르지 않는다', async () => {
    const pending = deferred<WorkspaceSizeList>();
    sizesMock.mockReturnValueOnce(pending.promise);
    const { unmount } = renderCreate();
    unmount();
    expect(signalOfSizes(0).aborted).toBe(true);
    pending.resolve(sizes);
    await flush();
    expect(options.onResultUnknown).not.toHaveBeenCalled();
  });

  it('StrictMode: 첫 요청은 취소되고 두 번째로 고를 수 있게 된다. 콜백은 없다', async () => {
    sizesMock.mockResolvedValue(sizes);
    const { result } = renderCreate(true);
    expect(sizesMock).toHaveBeenCalledTimes(2);
    expect(signalOfSizes(0).aborted).toBe(true);
    await flush();
    expect(result.current.state.sizes.status).toBe('ready');
    expect(options.onResultUnknown).not.toHaveBeenCalled();
  });
});

describe('만들기', () => {
  it('크기가 준비되기 전에는 요청하지 않는다', async () => {
    sizesMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderCreate();
    act(() => result.current.editName('lab1'));
    act(() => result.current.submit());
    expect(createMock).not.toHaveBeenCalled();
    expect(result.current.state.submitting).toBe(false);
  });

  it('빈 이름이면 요청하지 않고 이름 칸 에러', async () => {
    const { result } = await renderReady('  ');
    act(() => result.current.submit());
    expect(createMock).not.toHaveBeenCalled();
    expect(result.current.state.nameError).toBe(
      ErrorCode.WORKSPACE_NAME_REQUIRED,
    );
  });

  it('고른 크기와 입력한 이름을 보낸다. 같은 작업 안의 입력도 반영한다', async () => {
    createMock.mockReturnValue(new Promise(() => {}));
    const { result } = await renderReady();
    act(() => {
      result.current.selectSize('medium');
      result.current.editName('Lab 2');
      result.current.submit();
    });
    expect(createMock).toHaveBeenCalledWith({
      name: 'Lab 2',
      size: 'medium',
      token: 'tok',
      signal: expect.any(AbortSignal),
    });
    expect(result.current.state.submitting).toBe(true);
  });

  it('이름의 앞뒤 공백은 지워 보낸다', async () => {
    createMock.mockReturnValue(new Promise(() => {}));
    const { result } = await renderReady();
    act(() => {
      result.current.editName(' lab-1 ');
      result.current.submit();
    });
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab-1' }),
    );
  });

  it('연타해도 요청은 하나다', async () => {
    createMock.mockReturnValue(new Promise(() => {}));
    const { result } = await renderReady();
    act(() => {
      result.current.submit();
      result.current.submit();
    });
    act(() => result.current.submit());
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('201이면 onCreated. 뒤이어 닫혀도(언마운트) onResultUnknown은 없다', async () => {
    createMock.mockResolvedValue(undefined);
    const { result, unmount } = await renderReady();
    act(() => result.current.submit());
    await flush();
    expect(options.onCreated).toHaveBeenCalledTimes(1);
    expect(options.onCreated).toHaveBeenCalledWith('lab1');
    expect(result.current.state.submitting).toBe(false);
    unmount();
    expect(options.onResultUnknown).not.toHaveBeenCalled();
    expect(signalOfCreate(0).aborted).toBe(false);
  });

  it('onCreated에는 보낸 이름(앞뒤 공백을 지운 값)을 넘긴다', async () => {
    createMock.mockResolvedValue(undefined);
    const { result } = await renderReady(' lab2 ');
    act(() => result.current.submit());
    await flush();
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'lab2' }),
    );
    expect(options.onCreated).toHaveBeenCalledWith('lab2');
  });

  it.each([
    ErrorCode.WORKSPACE_INVALID_NAME,
    ErrorCode.WORKSPACE_NAME_DUPLICATED,
    ErrorCode.WORKSPACE_NAME_DELETING,
  ])('$code는 이름 칸 에러, 콜백 없음', async (detail) => {
    createMock.mockRejectedValue(new AppError(detail));
    const { result } = await renderReady();
    act(() => result.current.submit());
    await flush();
    expect(result.current.state).toMatchObject({
      submitting: false,
      nameError: detail,
      formError: null,
      name: 'lab1',
    });
    expect(options.onCreated).not.toHaveBeenCalled();
    expect(options.onResultUnknown).not.toHaveBeenCalled();
  });

  it.each([
    ['workspace_limit_exceeded', ErrorCode.WORKSPACE_LIMIT_EXCEEDED],
    ['tenant_not_ready', ErrorCode.TENANT_NOT_READY],
    ['invalid_parameter', ErrorCode.INVALID_PARAMETER],
  ])('%s는 대화상자 에러, 목록을 다시 읽지 않는다', async (_code, detail) => {
    createMock.mockRejectedValue(new AppError(detail));
    const { result } = await renderReady();
    act(() => result.current.submit());
    await flush();
    expect(result.current.state.formError).toEqual(detail);
    expect(options.onResultUnknown).not.toHaveBeenCalled();
  });

  it.each([
    [
      '네트워크',
      new AppError(ErrorCode.NETWORK_ERROR),
      ErrorCode.NETWORK_ERROR,
    ],
    ['500', new AppError(ErrorCode.UNKNOWN_ERROR), ErrorCode.UNKNOWN_ERROR],
    ['예상 못 한 예외', new Error('boom'), ErrorCode.UNKNOWN_ERROR],
  ])(
    '결과를 모르는 실패(%s)는 대화상자 에러 + onResultUnknown',
    async (_label, error, detail) => {
      createMock.mockRejectedValue(error);
      const { result } = await renderReady();
      act(() => result.current.submit());
      await flush();
      expect(result.current.state.formError).toEqual(detail);
      expect(options.onResultUnknown).toHaveBeenCalledTimes(1);
      expect(options.onCreated).not.toHaveBeenCalled();
    },
  );

  it('결과 모름 실패 뒤 닫혀도(언마운트) onResultUnknown은 한 번뿐이다', async () => {
    createMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { result, unmount } = await renderReady();
    act(() => result.current.submit());
    await flush();
    unmount();
    expect(options.onResultUnknown).toHaveBeenCalledTimes(1);
  });

  it('실패 뒤 다시 만들 수 있다', async () => {
    createMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    createMock.mockResolvedValueOnce(undefined);
    const { result } = await renderReady();
    act(() => result.current.submit());
    await flush();
    act(() => result.current.submit());
    await flush();
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(options.onCreated).toHaveBeenCalledTimes(1);
  });

  it('401이면 로그인 화면으로 가고 결과 모름 콜백은 없다', async () => {
    createMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { result } = await renderReady();
    act(() => result.current.submit());
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
    expect(options.onResultUnknown).not.toHaveBeenCalled();
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    const { result } = await renderReady();
    readMock.mockReturnValue(null);
    act(() => result.current.submit());
    await flush();
    expect(createMock).not.toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });

  it('처리 중에 닫히면(언마운트) 요청을 취소하고 onResultUnknown, 늦은 응답은 버린다', async () => {
    const pending = deferred<void>();
    createMock.mockReturnValueOnce(pending.promise);
    const { result, unmount } = await renderReady();
    act(() => result.current.submit());
    unmount();
    expect(signalOfCreate(0).aborted).toBe(true);
    expect(options.onResultUnknown).toHaveBeenCalledTimes(1);

    pending.resolve();
    await flush();
    expect(options.onCreated).not.toHaveBeenCalled();
    expect(options.onResultUnknown).toHaveBeenCalledTimes(1);
  });

  it('콜백은 렌더마다 바뀐 최신 값을 부른다', async () => {
    createMock.mockResolvedValue(undefined);
    const { result, rerender } = await renderReady();
    const first = options.onCreated;
    options = { onCreated: vi.fn(), onResultUnknown: vi.fn() };
    rerender();
    act(() => result.current.submit());
    await flush();
    expect(first).not.toHaveBeenCalled();
    expect(options.onCreated).toHaveBeenCalledTimes(1);
  });
});

describe('초점', () => {
  it('열면 이름 칸에, 이름 칸 에러 때 다시 준다', async () => {
    sizesMock.mockResolvedValue(sizes);
    const input = document.createElement('input');
    document.body.append(input);
    const focus = vi.spyOn(input, 'focus');
    const { result, rerender } = renderHook(
      () => {
        const handle = useWorkspaceCreate(options);
        handle.nameRef.current = input;
        return handle;
      },
      { wrapper },
    );
    expect(focus).toHaveBeenCalledTimes(1);
    await flush();
    rerender();
    act(() => result.current.submit()); // 빈 이름
    expect(focus).toHaveBeenCalledTimes(2);
    input.remove();
  });
});

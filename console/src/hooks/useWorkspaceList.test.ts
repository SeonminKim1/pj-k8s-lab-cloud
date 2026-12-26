import { act, render, renderHook } from '@testing-library/react';
import { createElement, useEffect, useState, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import {
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  startWorkspace,
  stopWorkspace,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type {
  Workspace,
  WorkspaceDetail,
  WorkspaceStatus,
} from '../types/workspace';
import {
  failureToast,
  retrySkippedToast,
  successToast,
  type WorkspaceToastContent,
} from '../lib/workspaceToast';
import type { ToastInput } from '../types/toast';
import {
  useWorkspaceList,
  type WorkspaceListHandle,
  type WorkspaceListOptions,
} from './useWorkspaceList';
import { ToastContext } from './useToastContext';
import { useWorkspacePolling } from './useWorkspacePolling';
import { WorkspacePollingContext } from './useWorkspacePollingContext';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  stopWorkspace: vi.fn(),
  startWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const getMock = vi.mocked(getWorkspace);
const stopMock = vi.mocked(stopWorkspace);
const startMock = vi.mocked(startWorkspace);
const deleteMock = vi.mocked(deleteWorkspace);
const readMock = vi.mocked(sessionRepository.read);

function ws(name: string, status: WorkspaceStatus = 'running'): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-17T09:30:00.000Z'),
  };
}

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

/** 사용량 화면에 도착했는지 기록한다. */
const onUsage = vi.fn();
function UsageProbe(): null {
  useEffect(() => onUsage(), []);
  return null;
}

/** 토스트 Context 대신 띄운 토스트를 기록한다. */
const toastShow = vi.fn<(input: ToastInput) => void>();
const toastApi = { show: toastShow, dismiss: vi.fn() };
function shownToasts(): ToastInput[] {
  return toastShow.mock.calls.map(([input]) => input);
}
function lastToast(): ToastInput | undefined {
  return shownToasts().at(-1);
}
/** 마지막 토스트가 lib가 만든 내용과 같은지(다음 동작은 버튼 이름으로 본다). */
function expectLastToast(
  content: WorkspaceToastContent,
  actionLabel: string | null = null,
): void {
  const toast = lastToast();
  expect(toast).toMatchObject({
    key: content.key,
    tone: content.tone,
    title: content.title,
    detail: content.detail,
  });
  expect(toast?.action?.label ?? null).toBe(actionLabel);
}

function routes(children: ReactNode): ReactNode {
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
      createElement(Route, {
        path: '/usage',
        element: createElement(UsageProbe),
      }),
    ),
  );
}
function wrapper({ children }: { children: ReactNode }): ReactNode {
  return routes(children);
}

let visibility: DocumentVisibilityState = 'visible';
/** 가짜 시간을 진행하고 그 사이 끝난 promise를 반영한다. */
async function advance(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  readMock.mockReturnValue({
    accessToken: 'tok',
    expiresAt: Date.now() + 3_600_000,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  for (const mock of [listMock, getMock, stopMock, startMock, deleteMock]) {
    mock.mockReset();
  }
});

/** 목록 화면 쪽 hook 결과와, 목록 화면만 내리는 함수. */
type ListView = {
  result: { current: WorkspaceListHandle };
  /** 레이아웃(폴링)과 목록 화면을 모두 내린다. */
  unmount: () => void;
  /** 목록 화면만 내린다(다른 화면으로 이동). 폴링은 이어진다. */
  unmountList: () => void;
};

function ListProbe({
  resultRef,
  options,
}: {
  resultRef: { current: WorkspaceListHandle };
  options?: WorkspaceListOptions;
}): null {
  const handle = useWorkspaceList(options);
  // renderHook처럼 커밋마다 최신 결과를 남긴다.
  useEffect(() => {
    resultRef.current = handle;
  });
  return null;
}

/** 레이아웃처럼 폴링을 제공하고, 그 안에서 목록 화면 쪽 자식만 켜고 끌 수 있게 한다. */
function Host({
  result,
  showRef,
  options,
}: {
  result: { current: WorkspaceListHandle };
  showRef: { current: (show: boolean) => void };
  options?: WorkspaceListOptions;
}): ReactNode {
  const polling = useWorkspacePolling();
  const [show, setShow] = useState(true);
  useEffect(() => {
    showRef.current = setShow;
  }, [showRef]);
  return createElement(
    ToastContext,
    { value: toastApi },
    createElement(
      WorkspacePollingContext,
      { value: polling },
      show ? createElement(ListProbe, { resultRef: result, options }) : null,
    ),
  );
}

function renderList(options?: WorkspaceListOptions): ListView {
  const result = { current: null as unknown as WorkspaceListHandle };
  const showRef = { current: (_show: boolean): void => {} };
  const view = render(
    routes(createElement(Host, { result, showRef, options })),
  );
  return {
    result,
    unmount: view.unmount,
    unmountList: () => act(() => showRef.current(false)),
  };
}

/** 목록이 보인 상태(`a` 하나, 실행 중)로 시작한다. */
async function renderReady(options?: WorkspaceListOptions) {
  listMock.mockResolvedValue([ws('a')]);
  const view = renderList(options);
  await advance(0);
  listMock.mockClear();
  return view;
}

describe('목록과 폴링', () => {
  it('목록·불러오기 상태는 레이아웃의 폴링에서 온다', async () => {
    const { result } = await renderReady();
    expect(result.current.state).toMatchObject({
      load: 'ready',
      items: [ws('a')],
      refreshFailed: false,
      busy: [],
    });
  });

  it('retry·reload는 폴링의 것이다', async () => {
    const { result } = await renderReady();
    listMock.mockResolvedValue([ws('b')]);
    act(() => result.current.reload());
    await advance(0);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(result.current.state.items.map((w) => w.name)).toEqual(['b']);
  });

  it('목록 화면을 내려도 폴링은 이어진다', async () => {
    const { unmountList } = await renderReady();
    unmountList();
    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('폴링 제공자 밖에서 부르면 예외를 던진다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useWorkspaceList(), { wrapper })).toThrow(
      'WorkspacePollingContext',
    );
  });
});

describe('중지·시작·삭제', () => {
  it.each([
    ['stop', stopMock],
    ['start', startMock],
  ] as const)(
    '%s: 처리 중으로 표시하고, 성공하면 바로 목록을 다시 부른 뒤 처리 중을 푼다',
    async (action, mock) => {
      const request = deferred<void>();
      mock.mockReturnValue(request.promise);
      const { result } = await renderReady();

      act(() => result.current[action]('a'));
      expect(mock).toHaveBeenCalledWith({
        name: 'a',
        token: 'tok',
        signal: expect.any(AbortSignal),
      });
      expect(result.current.state.busy).toEqual(['a']);

      request.resolve();
      await advance(0);
      expect(listMock).toHaveBeenCalledTimes(1);
      expect(result.current.state.busy).toEqual([]);
    },
  );

  it('성공 뒤 다시 불러온 목록이 올 때까지 처리 중으로 둔다', async () => {
    stopMock.mockResolvedValue(undefined);
    const { result } = await renderReady();
    const list = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(list.promise);

    act(() => result.current.stop('a'));
    await advance(0);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(result.current.state.busy).toEqual(['a']);
    // 옛 상태에서 다시 눌러도 요청이 가지 않는다.
    act(() => result.current.stop('a'));
    expect(stopMock).toHaveBeenCalledTimes(1);

    list.resolve([{ ...ws('a'), desiredState: 'stopped' }]);
    await advance(0);
    expect(result.current.state.busy).toEqual([]);
    expect(result.current.state.items[0].desiredState).toBe('stopped');
  });

  it('다시 불러오기가 실패해도 처리 중은 풀린다', async () => {
    stopMock.mockResolvedValue(undefined);
    const { result } = await renderReady();
    listMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    act(() => result.current.stop('a'));
    await advance(0);
    expect(result.current.state.busy).toEqual([]);
    expect(result.current.state.refreshFailed).toBe(true);
  });

  it('연타해도 요청은 한 번이고, 처리 중에는 같은 항목의 다른 동작도 무시한다', async () => {
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    act(() => {
      result.current.stop('a');
      result.current.stop('a');
      result.current.start('a');
      result.current.open('a');
    });
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(startMock).not.toHaveBeenCalled();
  });

  it('다른 항목은 영향을 받지 않는다', async () => {
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    act(() => {
      result.current.stop('a');
      result.current.stop('b');
    });
    expect(stopMock).toHaveBeenCalledTimes(2);
    expect(result.current.state.busy).toEqual(['a', 'b']);
  });

  it('삭제는 확인 없이 바로 요청하고 성공하면 목록을 다시 부른다', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    deleteMock.mockResolvedValue(undefined);
    const { result } = await renderReady();
    act(() => result.current.remove('a'));
    expect(confirm).not.toHaveBeenCalled();
    expect(deleteMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'a', token: 'tok' }),
    );
    await advance(0);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('404면 실패 토스트(다시 시도 없음)를 띄우고 목록을 다시 부른다', async () => {
    stopMock.mockRejectedValue(new AppError(ErrorCode.WORKSPACE_NOT_FOUND));
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'stop',
        error: ErrorCode.WORKSPACE_NOT_FOUND,
      }),
    );
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(result.current.state.busy).toEqual([]);
  });

  it.each([
    [
      '네트워크',
      new AppError(ErrorCode.NETWORK_ERROR),
      ErrorCode.NETWORK_ERROR,
    ],
    ['500', new AppError(ErrorCode.UNKNOWN_ERROR), ErrorCode.UNKNOWN_ERROR],
    ['예상 못 한 에러', new Error('x'), ErrorCode.UNKNOWN_ERROR],
  ])(
    '%s 실패는 다시 시도가 붙은 실패 토스트를 띄우고 버튼을 다시 켠다(목록은 다시 부르지 않는다)',
    async (_, error, expected) => {
      startMock.mockRejectedValue(error);
      const { result } = await renderReady();
      act(() => result.current.start('a'));
      await advance(0);
      expectLastToast(
        failureToast({ name: 'a', action: 'start', error: expected }),
        '다시 시도',
      );
      expect(lastToast()?.action).toMatchObject({
        ariaLabel: 'a 시작 다시 시도',
        navigates: false,
      });
      expect(result.current.state.busy).toEqual([]);
      expect(listMock).not.toHaveBeenCalled();
    },
  );

  it('401이면 로그인 화면으로 간다', async () => {
    stopMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    expect(onLogin).toHaveBeenCalled();
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    const { result } = await renderReady();
    readMock.mockReturnValue(null);
    act(() => result.current.stop('a'));
    await advance(0);
    expect(stopMock).not.toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
    expect(result.current.state.busy).toEqual([]);
  });
});

type FakeTab = {
  opener: unknown;
  close: ReturnType<typeof vi.fn>;
  location: { href: string };
};
function fakeTab(): FakeTab {
  return { opener: {}, close: vi.fn(), location: { href: 'about:blank' } };
}
function spyOpen(tab: FakeTab | null) {
  return vi
    .spyOn(window, 'open')
    .mockReturnValue(tab as unknown as Window | null);
}

const readyDetail: WorkspaceDetail = {
  ...ws('a'),
  url: 'http://w1.127.0.0.1.sslip.io:8080/',
  token: 'nb tok',
};

describe('열기', () => {
  it('빈 탭을 먼저 열고 opener를 끊은 뒤, 상세를 받아 노트북으로 보낸다', async () => {
    const tab = fakeTab();
    const open = spyOpen(tab);
    const detail = deferred<WorkspaceDetail>();
    getMock.mockReturnValue(detail.promise);
    const { result } = await renderReady();

    act(() => result.current.open('a'));
    expect(open).toHaveBeenCalledWith('about:blank', '_blank');
    expect(tab.opener).toBeNull();
    expect(getMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'a', token: 'tok' }),
    );
    expect(result.current.state.busy).toEqual(['a']);

    detail.resolve(readyDetail);
    await advance(0);
    expect(tab.location.href).toBe(
      'http://w1.127.0.0.1.sslip.io:8080/lab?token=nb%20tok',
    );
    expect(tab.close).not.toHaveBeenCalled();
    expect(result.current.state.busy).toEqual([]);
    // 열기는 새 탭이 결과라 성공 토스트가 없다.
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('세션이 없으면 탭을 열지 않고 로그인 화면으로 간다', async () => {
    const open = spyOpen(fakeTab());
    const { result } = await renderReady();
    readMock.mockReturnValue(null);
    act(() => result.current.open('a'));
    await advance(0);
    expect(open).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });

  it('탭이 막히면(null) 요청 없이 팝업 안내를 띄운다', async () => {
    spyOpen(null);
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    expect(getMock).not.toHaveBeenCalled();
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'open',
        error: ErrorCode.POPUP_BLOCKED,
      }),
    );
    expect(result.current.state.busy).toEqual([]);
  });

  it.each<[string, Partial<WorkspaceDetail>]>([
    ['토큰 null', { token: null }],
    ['상태가 실행 중이 아님', { status: 'pending' }],
    ['원하는 상태가 중지', { desiredState: 'stopped' }],
  ])('%s이면 탭을 닫고 준비 중 안내 + 목록 다시 부르기', async (_, patch) => {
    const tab = fakeTab();
    spyOpen(tab);
    getMock.mockResolvedValue({ ...readyDetail, ...patch });
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    await advance(0);
    expect(tab.close).toHaveBeenCalled();
    expect(tab.location.href).toBe('about:blank');
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'open',
        error: ErrorCode.WORKSPACE_ACCESS_NOT_READY,
      }),
    );
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it.each([[null], ['javascript:alert(1)//']])(
    'url이 %s이면 탭을 닫고 UNKNOWN_ERROR 알림(목록은 다시 부르지 않는다)',
    async (url) => {
      const tab = fakeTab();
      spyOpen(tab);
      getMock.mockResolvedValue({ ...readyDetail, url });
      const { result } = await renderReady();
      act(() => result.current.open('a'));
      await advance(0);
      expect(tab.close).toHaveBeenCalled();
      expect(tab.location.href).toBe('about:blank');
      expectLastToast(
        failureToast({
          name: 'a',
          action: 'open',
          error: ErrorCode.UNKNOWN_ERROR,
        }),
      );
      expect(listMock).not.toHaveBeenCalled();
    },
  );

  it('응답 모양 오류(UNKNOWN_ERROR)면 탭을 닫고 알림', async () => {
    const tab = fakeTab();
    spyOpen(tab);
    getMock.mockRejectedValue(new AppError(ErrorCode.UNKNOWN_ERROR));
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    await advance(0);
    expect(tab.close).toHaveBeenCalled();
    // 열기 실패에는 다시 시도를 붙이지 않는다(SPEC "토스트").
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'open',
        error: ErrorCode.UNKNOWN_ERROR,
      }),
    );
    expect(result.current.state.busy).toEqual([]);
  });

  it('404면 탭을 닫고 알림 + 목록 다시 부르기', async () => {
    const tab = fakeTab();
    spyOpen(tab);
    getMock.mockRejectedValue(new AppError(ErrorCode.WORKSPACE_NOT_FOUND));
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    await advance(0);
    expect(tab.close).toHaveBeenCalled();
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'open',
        error: ErrorCode.WORKSPACE_NOT_FOUND,
      }),
    );
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('401이면 탭을 닫고 로그인 화면으로 간다', async () => {
    const tab = fakeTab();
    spyOpen(tab);
    getMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    await advance(0);
    expect(tab.close).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });

  it('탭을 연 직후 세션이 사라지면 요청 없이 빈 탭을 닫는다', async () => {
    const tab = fakeTab();
    spyOpen(tab);
    const { result } = await renderReady();
    readMock
      .mockReturnValueOnce({ accessToken: 'tok', expiresAt: Date.now() + 1 })
      .mockReturnValue(null);
    act(() => result.current.open('a'));
    await advance(0);
    expect(getMock).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
    expect(result.current.state.busy).toEqual([]);
  });

  it('처리 중 예상 못 한 예외가 나도 처리 중이 풀리고 알림이 뜬다', async () => {
    const tab = fakeTab();
    // 이동 대입이 던지는 경우(예: 브라우저가 막음)
    Object.defineProperty(tab.location, 'href', {
      set: () => {
        throw new Error('blocked');
      },
      get: () => 'about:blank',
    });
    spyOpen(tab);
    getMock.mockResolvedValue(readyDetail);
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    await advance(0);
    expect(result.current.state.busy).toEqual([]);
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'open',
        error: ErrorCode.UNKNOWN_ERROR,
      }),
    );
  });

  it('기다리는 사이 유저가 빈 탭을 닫았으면 이동도 알림도 하지 않는다', async () => {
    const tab = { ...fakeTab(), closed: false };
    spyOpen(tab);
    const detail = deferred<WorkspaceDetail>();
    getMock.mockReturnValue(detail.promise);
    const { result } = await renderReady();
    act(() => result.current.open('a'));
    tab.closed = true;
    detail.resolve(readyDetail);
    await advance(0);
    expect(tab.location.href).toBe('about:blank');
    expect(toastShow).not.toHaveBeenCalled();
    expect(result.current.state.busy).toEqual([]);
  });

  it('연타해도 탭은 하나만 연다', async () => {
    const open = spyOpen(fakeTab());
    getMock.mockReturnValue(deferred<WorkspaceDetail>().promise);
    const { result } = await renderReady();
    act(() => {
      result.current.open('a');
      result.current.open('a');
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledTimes(1);
  });
});

describe('토스트', () => {
  it.each([
    ['stop', stopMock, '사용량 보기'],
    ['start', startMock, null],
    ['remove', deleteMock, null],
  ] as const)(
    '%s 성공: 요청이 끝나면 성공 토스트를 띄운다',
    async (method, mock, nextLabel) => {
      mock.mockResolvedValue(undefined);
      const { result } = await renderReady();
      act(() => result.current[method]('a'));
      await advance(0);
      const action = method === 'remove' ? 'delete' : method;
      const content = successToast('a', action);
      if (content === null) throw new Error('성공 문구가 있어야 한다');
      expectLastToast(content, nextLabel);
      expect(shownToasts()).toHaveLength(1);
    },
  );

  it('응답 전에는 토스트를 띄우지 않는다(결과를 미리 말하지 않는다)', async () => {
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('중지 성공의 사용량 보기는 /usage로 간다', async () => {
    stopMock.mockResolvedValue(undefined);
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    const action = lastToast()?.action;
    expect(action).toMatchObject({ ariaLabel: '사용량 보기', navigates: true });
    act(() => action?.run());
    expect(onUsage).toHaveBeenCalledTimes(1);
  });

  it('만들기 성공 토스트에 이름이 들어간다', async () => {
    const { result } = await renderReady();
    act(() => result.current.notifyCreated('lab9'));
    const content = successToast('lab9', 'create');
    if (content === null) throw new Error('성공 문구가 있어야 한다');
    expectLastToast(content);
  });

  it('삭제 성공 토스트를 따로 띄울 수 있다(상세에서 지우고 목록으로 왔을 때)', async () => {
    const { result } = await renderReady();
    act(() => result.current.notifyDeleted('lab9'));
    const content = successToast('lab9', 'delete');
    if (content === null) throw new Error('성공 문구가 있어야 한다');
    expectLastToast(content);
  });

  it('언마운트 뒤 늦게 끝난 요청은 토스트를 띄우지 않는다', async () => {
    const request = deferred<void>();
    stopMock.mockReturnValue(request.promise);
    const { result, unmountList } = await renderReady();
    act(() => result.current.stop('a'));
    unmountList();
    request.resolve();
    await advance(0);
    expect(toastShow).not.toHaveBeenCalled();
  });
});

describe('onDeleted', () => {
  it('삭제가 받아들여지면 토스트 없이 목록을 다시 부르고, 새 목록을 기다리지 않고 부른다', async () => {
    deleteMock.mockResolvedValue(undefined);
    const list = deferred<Workspace[]>();
    const onDeleted = vi.fn();
    const { result } = await renderReady({ onDeleted });
    listMock.mockReturnValue(list.promise);
    act(() => result.current.remove('a'));
    await advance(0);
    expect(onDeleted).toHaveBeenCalledWith('a');
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(toastShow).not.toHaveBeenCalled();
    // 화면이 옮겨 가기 전에 버튼이 다시 켜지지 않게 처리 중을 남긴다(언마운트가 정리한다).
    list.resolve([]);
    await advance(0);
    expect(result.current.state.busy).toEqual(['a']);
    let started = true;
    act(() => {
      started = result.current.remove('a');
    });
    expect(started).toBe(false);
    expect(deleteMock).toHaveBeenCalledTimes(1);
  });

  it('삭제 실패는 그대로 실패 토스트이고 onDeleted를 부르지 않는다', async () => {
    deleteMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const onDeleted = vi.fn();
    const { result } = await renderReady({ onDeleted });
    act(() => result.current.remove('a'));
    await advance(0);
    expect(onDeleted).not.toHaveBeenCalled();
    expectLastToast(
      failureToast({
        name: 'a',
        action: 'delete',
        error: ErrorCode.NETWORK_ERROR,
      }),
      '다시 시도',
    );
  });

  it('삭제 다시 시도가 성공해도 onDeleted를 부른다', async () => {
    deleteMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const onDeleted = vi.fn();
    const { result } = await renderReady({ onDeleted });
    act(() => result.current.remove('a'));
    await advance(0);
    deleteMock.mockResolvedValue(undefined);
    act(() => lastToast()?.action?.run());
    await advance(0);
    expect(onDeleted).toHaveBeenCalledWith('a');
  });

  it('중지·시작 성공은 onDeleted와 상관없이 성공 토스트', async () => {
    stopMock.mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    const { result } = await renderReady({ onDeleted });
    act(() => result.current.stop('a'));
    await advance(0);
    expect(onDeleted).not.toHaveBeenCalled();
    const content = successToast('a', 'stop');
    if (content === null) throw new Error('성공 문구가 있어야 한다');
    expectLastToast(content, '사용량 보기');
  });

  it('삭제 도중 화면을 떠나면 onDeleted를 부르지 않는다', async () => {
    const request = deferred<void>();
    deleteMock.mockReturnValue(request.promise);
    const onDeleted = vi.fn();
    const { result, unmountList } = await renderReady({ onDeleted });
    act(() => result.current.remove('a'));
    unmountList();
    request.resolve();
    await advance(0);
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('다시 시도', () => {
  /** `a`의 중지가 네트워크로 실패한 뒤의 다시 시도 함수. */
  async function failStop(options?: WorkspaceListOptions) {
    stopMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const view = await renderReady(options);
    act(() => view.result.current.stop('a'));
    await advance(0);
    const action = lastToast()?.action;
    if (!action) throw new Error('다시 시도가 있어야 한다');
    toastShow.mockClear();
    return { ...view, action };
  }

  it('동작이 켜져 있으면 같은 요청을 다시 보내고 성공 토스트를 띄운다', async () => {
    const { result, action } = await failStop();
    stopMock.mockResolvedValue(undefined);
    act(() => action.run());
    expect(stopMock).toHaveBeenCalledTimes(2);
    expect(result.current.state.busy).toEqual(['a']);
    await advance(0);
    const content = successToast('a', 'stop');
    if (content === null) throw new Error('성공 문구가 있어야 한다');
    expectLastToast(content, '사용량 보기');
  });

  it('삭제의 다시 시도는 확인 없이 다시 삭제한다', async () => {
    deleteMock.mockRejectedValueOnce(new AppError(ErrorCode.UNKNOWN_ERROR));
    const { result } = await renderReady();
    act(() => result.current.remove('a'));
    await advance(0);
    expect(lastToast()?.action?.ariaLabel).toBe('a 삭제 다시 시도');
    deleteMock.mockReturnValue(deferred<void>().promise);
    act(() => lastToast()?.action?.run());
    expect(deleteMock).toHaveBeenCalledTimes(2);
  });

  it('누르는 시점의 목록에서 동작이 꺼졌으면 요청하지 않고 안내한다', async () => {
    const { action } = await failStop();
    // 폴링으로 상태가 바뀌었다(정리 중이면 중지가 꺼진다).
    listMock.mockResolvedValue([ws('a', 'deleting')]);
    await advance(30_000);
    act(() => action.run());
    expect(stopMock).toHaveBeenCalledTimes(1);
    expectLastToast(retrySkippedToast('a', 'stop'));
  });

  it('항목이 목록에서 사라졌으면 요청하지 않고 안내한다', async () => {
    const { action } = await failStop();
    listMock.mockResolvedValue([]);
    await advance(30_000);
    act(() => action.run());
    expect(stopMock).toHaveBeenCalledTimes(1);
    expectLastToast(retrySkippedToast('a', 'stop'));
  });

  it('그 항목이 처리 중이면 요청하지 않고 안내한다', async () => {
    const { result, action } = await failStop();
    startMock.mockReturnValue(deferred<void>().promise);
    act(() => result.current.start('a'));
    act(() => action.run());
    expect(stopMock).toHaveBeenCalledTimes(1);
    expectLastToast(retrySkippedToast('a', 'stop'));
  });

  it('목록 화면을 떠난 뒤에는 아무것도 하지 않는다', async () => {
    const { unmountList, action } = await failStop();
    unmountList();
    act(() => action.run());
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(toastShow).not.toHaveBeenCalled();
  });

  it('다시 시도로 시작해도 onActionStarted를 부른다', async () => {
    const onActionStarted = vi.fn();
    const { action } = await failStop({ onActionStarted });
    onActionStarted.mockClear();
    stopMock.mockReturnValue(deferred<void>().promise);
    act(() => action.run());
    expect(onActionStarted).toHaveBeenCalledWith('a');
  });
});

describe('onActionStarted', () => {
  it('동작이 시작될 때만 이름과 함께 부른다(처리 중·세션 없음·팝업 차단은 부르지 않는다)', async () => {
    const onActionStarted = vi.fn();
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady({ onActionStarted });
    act(() => result.current.stop('a'));
    act(() => result.current.stop('a'));
    expect(onActionStarted).toHaveBeenCalledTimes(1);
    expect(onActionStarted).toHaveBeenCalledWith('a');

    spyOpen(null);
    act(() => result.current.open('b'));
    readMock.mockReturnValue(null);
    act(() => result.current.start('c'));
    expect(onActionStarted).toHaveBeenCalledTimes(1);
  });
});

describe('동작의 반환값(시작했는지)', () => {
  it('시작하면 true, 처리 중이면 false', async () => {
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    let first = false;
    let second = true;
    act(() => {
      first = result.current.stop('a');
      second = result.current.start('a');
    });
    expect([first, second]).toEqual([true, false]);
  });

  it('열기: 정상이면 true, 팝업이 막히면 false, 세션이 없으면 false', async () => {
    getMock.mockReturnValue(deferred<WorkspaceDetail>().promise);
    const { result } = await renderReady();
    spyOpen(null);
    let blocked = true;
    act(() => {
      blocked = result.current.open('a');
    });
    vi.restoreAllMocks();
    spyOpen(fakeTab());
    let opened = false;
    act(() => {
      opened = result.current.open('a');
    });
    readMock.mockReturnValue(null);
    let noSession = true;
    act(() => {
      noSession = result.current.open('b');
    });
    expect([blocked, opened, noSession]).toEqual([false, true, false]);
  });
});

describe('동작 중 언마운트', () => {
  it('열기 도중 떠나면 요청을 취소하고 빈 탭을 닫는다', async () => {
    const tab = fakeTab();
    spyOpen(tab);
    const detail = deferred<WorkspaceDetail>();
    getMock.mockReturnValue(detail.promise);
    const { result, unmountList } = await renderReady();
    act(() => result.current.open('a'));
    const signal = getMock.mock.calls[0][0].signal;

    unmountList();
    expect(signal?.aborted).toBe(true);
    expect(tab.close).toHaveBeenCalledTimes(1);

    detail.resolve(readyDetail);
    await advance(0);
    expect(tab.location.href).toBe('about:blank');
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('중지 도중 떠나면 요청을 취소하고, 늦은 결과로 목록을 부르지 않는다', async () => {
    const request = deferred<void>();
    stopMock.mockReturnValue(request.promise);
    const { result, unmountList } = await renderReady();
    act(() => result.current.stop('a'));
    const signal = stopMock.mock.calls[0][0].signal;

    unmountList();
    expect(signal?.aborted).toBe(true);
    request.resolve();
    await advance(0);
    expect(listMock).not.toHaveBeenCalled();
    // 폴링은 레이아웃 것이라 주기대로 이어진다.
    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});

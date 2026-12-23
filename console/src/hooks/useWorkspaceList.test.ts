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
  deleteConfirmMessage,
  useWorkspaceList,
  type WorkspaceListHandle,
} from './useWorkspaceList';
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
}: {
  resultRef: { current: WorkspaceListHandle };
}): null {
  const handle = useWorkspaceList();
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
}: {
  result: { current: WorkspaceListHandle };
  showRef: { current: (show: boolean) => void };
}): ReactNode {
  const polling = useWorkspacePolling();
  const [show, setShow] = useState(true);
  useEffect(() => {
    showRef.current = setShow;
  }, [showRef]);
  return createElement(
    WorkspacePollingContext,
    { value: polling },
    show ? createElement(ListProbe, { resultRef: result }) : null,
  );
}

function renderList(): ListView {
  const result = { current: null as unknown as WorkspaceListHandle };
  const showRef = { current: (_show: boolean): void => {} };
  const view = render(routes(createElement(Host, { result, showRef })));
  return {
    result,
    unmount: view.unmount,
    unmountList: () => act(() => showRef.current(false)),
  };
}

/** 목록이 보인 상태(`a` 하나, 실행 중)로 시작한다. */
async function renderReady() {
  listMock.mockResolvedValue([ws('a')]);
  const view = renderList();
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
      notice: null,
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

  it('새 동작을 시작하면 이전 알림을 지운다', async () => {
    stopMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    expect(result.current.state.notice?.code).toBe(
      ErrorCode.NETWORK_ERROR.code,
    );
    act(() => result.current.stop('a'));
    expect(result.current.state.notice).toBeNull();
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

  it('삭제는 확인 창에서 취소하면 요청하지 않는다', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { result } = await renderReady();
    act(() => result.current.remove('a'));
    expect(confirm).toHaveBeenCalledWith(deleteConfirmMessage('a'));
    expect(deleteMock).not.toHaveBeenCalled();
    expect(result.current.state.busy).toEqual([]);
  });

  it('삭제를 확인하면 요청하고 성공하면 목록을 다시 부른다', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    deleteMock.mockResolvedValue(undefined);
    const { result } = await renderReady();
    act(() => result.current.remove('a'));
    expect(deleteMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'a', token: 'tok' }),
    );
    await advance(0);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('처리 중이면 삭제 확인 창도 띄우지 않는다', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    stopMock.mockReturnValue(deferred<void>().promise);
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    act(() => result.current.remove('a'));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('확인 문구에 이름이 들어간다', () => {
    expect(deleteConfirmMessage('lab1')).toBe(
      'lab1을(를) 삭제할까요? 노트북의 파일도 함께 지워져요.',
    );
  });

  it('404면 알림을 띄우고 목록을 다시 부른다', async () => {
    stopMock.mockRejectedValue(new AppError(ErrorCode.WORKSPACE_NOT_FOUND));
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    expect(result.current.state.notice).toEqual(ErrorCode.WORKSPACE_NOT_FOUND);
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
    '%s 실패는 알림을 띄우고 버튼을 다시 켠다(목록은 다시 부르지 않는다)',
    async (_, error, expected) => {
      startMock.mockRejectedValue(error);
      const { result } = await renderReady();
      act(() => result.current.start('a'));
      await advance(0);
      expect(result.current.state.notice?.code).toBe(expected.code);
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
    expect(result.current.state.notice).toBeNull();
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

  it('알림을 닫는다', async () => {
    stopMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = await renderReady();
    act(() => result.current.stop('a'));
    await advance(0);
    act(() => result.current.dismissNotice());
    expect(result.current.state.notice).toBeNull();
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
    expect(result.current.state.notice).toBeNull();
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
    expect(result.current.state.notice).toBe(ErrorCode.POPUP_BLOCKED);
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
    expect(result.current.state.notice).toBe(
      ErrorCode.WORKSPACE_ACCESS_NOT_READY,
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
      expect(result.current.state.notice).toEqual(ErrorCode.UNKNOWN_ERROR);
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
    expect(result.current.state.notice).toEqual(ErrorCode.UNKNOWN_ERROR);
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
    expect(result.current.state.notice).toEqual(ErrorCode.WORKSPACE_NOT_FOUND);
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
    expect(result.current.state.notice).toEqual(ErrorCode.UNKNOWN_ERROR);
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
    expect(result.current.state.notice).toBeNull();
    expect(result.current.state.busy).toEqual([]);
  });

  it('팝업 차단 알림은 다음 열기가 시작되면 사라진다', async () => {
    getMock.mockReturnValue(deferred<WorkspaceDetail>().promise);
    const { result } = await renderReady();
    spyOpen(null);
    act(() => result.current.open('a'));
    expect(result.current.state.notice).toBe(ErrorCode.POPUP_BLOCKED);
    vi.restoreAllMocks();
    spyOpen(fakeTab());
    act(() => result.current.open('a'));
    expect(result.current.state.notice).toBeNull();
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

  it('삭제 취소면 false, 확인이면 true', async () => {
    deleteMock.mockReturnValue(deferred<void>().promise);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    const { result } = await renderReady();
    let canceled = true;
    act(() => {
      canceled = result.current.remove('a');
    });
    confirm.mockReturnValueOnce(true);
    let confirmed = false;
    act(() => {
      confirmed = result.current.remove('a');
    });
    expect([canceled, confirmed]).toEqual([false, true]);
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

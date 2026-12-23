import { act, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  useWorkspaceList,
  type WorkspaceListHandle,
} from '../hooks/useWorkspaceList';
import {
  initialWorkspaceListState,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import type { Workspace } from '../types/workspace';
import {
  WorkspaceCreatePage,
  type WorkspaceCreatePageProps,
} from './WorkspaceCreatePage';
import { WorkspaceListPage } from './WorkspaceListPage';

vi.mock('../hooks/useWorkspaceList', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useWorkspaceList')>()),
  useWorkspaceList: vi.fn(),
}));
const useWorkspaceListMock = vi.mocked(useWorkspaceList);

// 대화상자는 따로 테스트한다(WorkspaceCreatePage.test). 여기서는 열림과 콜백 연결만 본다.
vi.mock('./WorkspaceCreatePage', () => ({ WorkspaceCreatePage: vi.fn() }));
const createPageMock = vi.mocked(WorkspaceCreatePage);
let createMounts = 0;
function FakeCreatePage() {
  useEffect(() => {
    createMounts += 1;
  }, []);
  return <div role="dialog" aria-label="만들기 대화상자" />;
}
createPageMock.mockImplementation(FakeCreatePage);
/** 마지막으로 그린 대화상자 page의 props(콜백을 직접 부른다). */
function createProps(): WorkspaceCreatePageProps {
  const props = createPageMock.mock.lastCall?.[0];
  if (props === undefined) throw new Error('대화상자가 그려지지 않았다');
  return props;
}

function ws(patch: Partial<Workspace> & { name: string }): Workspace {
  return {
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status: 'running',
    reason: null,
    url: 'http://w1.127.0.0.1.sslip.io:8080/',
    // 로컬 시간으로 만들어 실행 환경 시간대와 상관없이 같은 문구를 본다.
    createdAt: new Date(2026, 11, 17, 9, 5),
    ...patch,
  };
}

let renderResult: ReturnType<typeof render>;

function renderPage(patch: Partial<WorkspaceListState>): WorkspaceListHandle {
  const handle: WorkspaceListHandle = {
    state: { ...initialWorkspaceListState, ...patch },
    retry: vi.fn(),
    reload: vi.fn(),
    stop: vi.fn(),
    start: vi.fn(),
    remove: vi.fn(),
    open: vi.fn(),
    notifyCreated: vi.fn(),
  };
  useWorkspaceListMock.mockReturnValue(handle);
  renderResult = render(<WorkspaceListPage />);
  return handle;
}

function card(name: string): HTMLElement {
  return screen.getByRole('article', { name });
}

// 임시(T9에서 삭제 모달로 바뀐다): 삭제 전 확인 창은 기본으로 확인한다.
beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  createMounts = 0;
});

describe('화면 상태', () => {
  it('처음 불러오는 중', () => {
    renderPage({});
    expect(
      screen.getByRole('heading', { level: 1, name: 'Workspace' }),
    ).toBeInTheDocument();
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
  });

  it('처음 불러오기 실패: 에러 문구와 다시 시도', async () => {
    const handle = renderPage({
      load: 'failed',
      loadError: ErrorCode.NETWORK_ERROR,
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      ErrorCode.NETWORK_ERROR.message,
    );
    const retry = screen.getByRole('button', { name: '목록 다시 시도' });
    expect(retry).toHaveTextContent('다시 시도');
    await userEvent.click(retry);
    expect(handle.retry).toHaveBeenCalled();
    // 버튼이 사라져도 탭 순서를 잃지 않게 제목으로 초점을 옮긴다.
    expect(
      screen.getByRole('heading', { level: 1, name: 'Workspace' }),
    ).toHaveFocus();
  });

  it('빈 목록', () => {
    renderPage({ load: 'ready', items: [] });
    expect(
      screen.getByText(
        '아직 workspace가 없어요. 만들기로 첫 workspace를 만들어 보세요.',
      ),
    ).toBeInTheDocument();
    // 브레드크럼(목록)만 있고 카드 목록은 없다.
    const crumbs = screen.getByRole('navigation', { name: '위치' });
    expect(
      screen.queryAllByRole('list').filter((list) => !crumbs.contains(list)),
    ).toHaveLength(0);
  });

  it('목록: 서버 순서대로 카드를 그린다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab2' }), ws({ name: 'lab1' })],
    });
    const names = screen
      .getAllByRole('article')
      .map((el) => el.getAttribute('aria-labelledby'))
      .map((id) => document.getElementById(id ?? '')?.textContent);
    expect(names).toEqual(['lab2', 'lab1']);
  });

  it('페이지 머리: 브레드크럼 "Workspace"와 제목, 화면 영역은 제목으로 이름 붙는다', () => {
    renderPage({ load: 'ready', items: [] });
    expect(screen.getByRole('navigation', { name: '위치' })).toHaveTextContent(
      'Workspace',
    );
    expect(screen.getByRole('region', { name: 'Workspace' })).toContainElement(
      screen.getByRole('heading', { level: 1 }),
    );
  });

  // 목록 화면을 떠나 있는 동안 마지막 폴링이 실패했으면, 돌아왔을 때(처음 렌더)부터 안내가 보인다
  // (025 SPEC "갱신 실패 안내는 폴링 상태다").
  it('갱신 실패: 마지막 목록과 안내를 함께 보인다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' })],
      refreshFailed: true,
    });
    expect(card('lab1')).toBeInTheDocument();
    const statuses = screen.getAllByRole('status');
    expect(
      statuses.some((el) =>
        el.textContent?.includes(ErrorCode.WORKSPACE_REFRESH_FAILED.message),
      ),
    ).toBe(true);
  });

  it('안내가 없어도 갱신 실패 status 영역은 있다(문구만 바뀐다). 동작 결과는 토스트라 알림 줄이 없다', () => {
    renderPage({ load: 'ready', items: [] });
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toBeEmptyDOMElement();
  });
});

describe('카드', () => {
  it('이름·크기·배지·만든 시각', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', size: 'medium' })],
    });
    const el = card('lab1');
    expect(within(el).getByText('medium')).toBeInTheDocument();
    expect(within(el).getByText('실행 중')).toBeInTheDocument();
    expect(within(el).getByText('2026-12-17 09:05')).toBeInTheDocument();
  });

  it('실패면 배지와 사유 문구', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'failed', reason: 'crash_loop' })],
    });
    const el = card('lab1');
    expect(within(el).getByText('실패')).toBeInTheDocument();
    expect(
      within(el).getByText(
        '노트북이 계속 종료되고 있어요. 중지했다가 다시 시작해 보세요.',
      ),
    ).toBeInTheDocument();
  });

  it('실패가 아니면 사유를 보이지 않는다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', reason: 'crash_loop' })],
    });
    expect(
      within(card('lab1')).queryByText(/노트북이 계속 종료/),
    ).not.toBeInTheDocument();
  });

  it('실행 중: 버튼 이름에 workspace 이름이 들어가고 열기는 새 탭을 알린다', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    const el = card('lab1');
    expect(
      within(el).getByRole('button', { name: 'lab1 열기, 새 탭' }),
    ).toBeEnabled();
    expect(within(el).getByRole('button', { name: 'lab1 중지' })).toBeEnabled();
    expect(within(el).getByRole('button', { name: 'lab1 삭제' })).toBeEnabled();
    expect(
      within(el).queryByRole('button', { name: 'lab1 시작' }),
    ).not.toBeInTheDocument();
  });

  it('중지됨: 시작이 보이고 열기는 꺼진다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'stopped', desiredState: 'stopped' })],
    });
    const el = card('lab1');
    expect(within(el).getByText('중지됨')).toBeInTheDocument();
    expect(within(el).getByRole('button', { name: 'lab1 시작' })).toBeEnabled();
    expect(
      within(el).getByRole('button', { name: 'lab1 열기, 새 탭' }),
    ).toBeDisabled();
  });

  it('처리 중인 항목만 버튼이 모두 꺼진다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
      busy: ['lab1'],
    });
    for (const button of within(card('lab1')).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
    for (const button of within(card('lab2')).getAllByRole('button')) {
      expect(button).toBeEnabled();
    }
  });

  it('모르는 상태는 알 수 없음이고 버튼이 모두 꺼진다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'unknown' })],
    });
    const el = card('lab1');
    expect(within(el).getByText('알 수 없음')).toBeInTheDocument();
    for (const button of within(el).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
  });

  it('버튼을 누르면 그 이름으로 hook에 올린다', async () => {
    const handle = renderPage({
      load: 'ready',
      items: [
        ws({ name: 'lab1' }),
        ws({ name: 'lab2', status: 'stopped', desiredState: 'stopped' }),
      ],
    });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'lab1 열기, 새 탭' }));
    await user.click(screen.getByRole('button', { name: 'lab1 중지' }));
    await user.click(screen.getByRole('button', { name: 'lab2 시작' }));
    await user.click(screen.getByRole('button', { name: 'lab2 삭제' }));
    expect(handle.open).toHaveBeenCalledWith('lab1');
    expect(handle.stop).toHaveBeenCalledWith('lab1');
    expect(handle.start).toHaveBeenCalledWith('lab2');
    expect(handle.remove).toHaveBeenCalledWith('lab2');
  });
});

describe('초점', () => {
  it('동작이 시작되면 꺼질 버튼 대신 카드 제목으로 초점을 옮긴다', async () => {
    const handle = renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    vi.mocked(handle.stop).mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'lab1 중지' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'lab1' }),
    ).toHaveFocus();
  });

  it('삭제 확인 창에서 취소하면 hook을 부르지 않고 초점을 그대로 둔다', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const handle = renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    const button = screen.getByRole('button', { name: 'lab1 삭제' });
    await userEvent.click(button);
    expect(window.confirm).toHaveBeenCalledWith(
      'lab1을(를) 삭제할까요? 노트북의 파일도 함께 지워져요.',
    );
    expect(handle.remove).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
  });

  it('동작이 시작되지 않으면(삭제 취소 등) 초점을 그대로 둔다', async () => {
    const handle = renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    vi.mocked(handle.remove).mockReturnValue(false);
    const button = screen.getByRole('button', { name: 'lab1 삭제' });
    await userEvent.click(button);
    expect(button).toHaveFocus();
  });

  it('초점이 있던 카드가 사라지면 목록 제목으로 옮긴다', () => {
    const handle = renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    screen.getByRole('heading', { level: 2, name: 'lab1' }).focus();
    useWorkspaceListMock.mockReturnValue({
      ...handle,
      state: { ...handle.state, items: [] },
    });
    renderResult.rerender(<WorkspaceListPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Workspace' }),
    ).toHaveFocus();
  });

  it('초점이 카드에 들어간 적 없이 body에 있으면 카드가 사라져도 옮기지 않는다', () => {
    const handle = renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    expect(document.activeElement).toBe(document.body);
    useWorkspaceListMock.mockReturnValue({
      ...handle,
      state: { ...handle.state, items: [ws({ name: 'lab2' })] },
    });
    renderResult.rerender(<WorkspaceListPage />);
    expect(document.activeElement).toBe(document.body);
  });

  it('카드에 있던 초점이 빈 곳으로 빠져나간 뒤에는 카드가 사라져도 옮기지 않는다', () => {
    const handle = renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    const heading = screen.getByRole('heading', { level: 2, name: 'lab1' });
    heading.focus();
    heading.blur();
    expect(document.activeElement).toBe(document.body);
    useWorkspaceListMock.mockReturnValue({
      ...handle,
      state: { ...handle.state, items: [] },
    });
    renderResult.rerender(<WorkspaceListPage />);
    expect(document.activeElement).toBe(document.body);
  });

  it('초점이 다른 곳에 있으면 카드가 사라져도 옮기지 않는다', () => {
    const handle = renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    const other = screen.getByRole('button', { name: 'lab2 중지' });
    other.focus();
    useWorkspaceListMock.mockReturnValue({
      ...handle,
      state: { ...handle.state, items: [ws({ name: 'lab2' })] },
    });
    renderResult.rerender(<WorkspaceListPage />);
    expect(other).toHaveFocus();
  });
});

describe('알림', () => {
  it('갱신 실패 안내에는 닫기 버튼이 없다', () => {
    renderPage({ load: 'ready', items: [], refreshFailed: true });
    expect(
      screen.queryByRole('button', { name: '알림 닫기' }),
    ).not.toBeInTheDocument();
  });
});

describe('만들기', () => {
  function createButton(): HTMLElement {
    return screen.getByRole('button', { name: '만들기' });
  }

  it.each([
    ['처음 불러오는 중', {}],
    [
      '처음 불러오기 실패',
      { load: 'failed', loadError: ErrorCode.NETWORK_ERROR },
    ],
  ] as const)('%s에는 만들기 버튼이 없다', (_label, patch) => {
    renderPage(patch);
    expect(
      screen.queryByRole('button', { name: '만들기' }),
    ).not.toBeInTheDocument();
  });

  it('빈 목록과 목록에는 만들기 버튼이 있고, 처음에는 대화상자가 없다. 초점도 옮기지 않는다', () => {
    renderPage({ load: 'ready', items: [] });
    expect(createButton()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(createButton()).not.toHaveFocus();
  });

  it('누르면 대화상자를 연다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    await userEvent.click(createButton());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('만들기 성공: 닫고 목록을 다시 읽고, 만들기 버튼에 초점', async () => {
    const handle = renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    createButton().blur();
    act(() => createProps().onCreated('lab1'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(handle.reload).toHaveBeenCalledTimes(1);
    expect(createButton()).toHaveFocus();
  });

  it('닫기: 목록을 다시 읽지 않고 만들기 버튼에 초점. 두 번 불려도 같다', async () => {
    const handle = renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    createButton().blur();
    act(() => {
      createProps().onClose();
      createProps().onClose();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(handle.reload).not.toHaveBeenCalled();
    expect(createButton()).toHaveFocus();
  });

  it('결과 모름: 대화상자는 열어 둔 채 목록을 다시 읽는다', async () => {
    const handle = renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    act(() => createProps().onResultUnknown());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(handle.reload).toHaveBeenCalledTimes(1);
  });

  it('다시 열면 새로 마운트한다(처음 상태)', async () => {
    renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    act(() => createProps().onClose());
    await userEvent.click(createButton());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(createMounts).toBe(2);
  });
});

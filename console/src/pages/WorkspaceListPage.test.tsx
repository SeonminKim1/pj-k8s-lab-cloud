import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useEffect, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  useWorkspaceList,
  type WorkspaceListHandle,
  type WorkspaceListOptions,
} from '../hooks/useWorkspaceList';
import { LayoutMonthUsageContext } from '../hooks/useLayoutMonthUsageContext';
import { WorkspacePollingContext } from '../hooks/useWorkspacePollingContext';
import { WorkspaceSizesContext } from '../hooks/useWorkspaceSizesContext';
import {
  initialWorkspaceListState,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import { createNavigationHarness } from '../test/navigationHarness';
import { initialWorkspacePollingState } from '../lib/workspacePollingReducer';
import type { UsageReport } from '../types/usage';
import type {
  NextRefresh,
  Workspace,
  WorkspaceSizeOption,
} from '../types/workspace';
import {
  WorkspaceCreatePage,
  type WorkspaceCreatePageProps,
} from './WorkspaceCreatePage';
import { WorkspaceListPage } from './WorkspaceListPage';

vi.mock('../hooks/useWorkspaceList', () => ({ useWorkspaceList: vi.fn() }));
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
    stopReason: null,
    url: 'http://w1.127.0.0.1.sslip.io:8080/',
    // 로컬 시간으로 만들어 실행 환경 시간대와 상관없이 같은 문구를 본다.
    createdAt: new Date(2026, 11, 17, 9, 5),
    ...patch,
  };
}

const GIB = 1024 ** 3;
function sizeOption(
  size: string,
  cpuMillicores: number,
  memoryBytes: number,
): [string, WorkspaceSizeOption] {
  return [
    size,
    {
      size,
      cpuMillicores,
      memoryBytes,
      storageBytes: 5 * GIB,
      pricePerHour: 1200,
    },
  ];
}
const SIZES: ReadonlyMap<string, WorkspaceSizeOption> = new Map([
  sizeOption('small', 500, GIB),
  sizeOption('medium', 1000, 2 * GIB),
  sizeOption('large', 2000, 4 * GIB),
]);

// 이번 달 사용량: lab1만 사용이 있다(만든 날 이후 시작한 항목). 다른 이름은 0개라 "0.00원".
const MONTH_USAGE: UsageReport = {
  month: { year: 2026, month: 12 },
  total: { usageMs: 0, amount: '1820.35' },
  days: [],
  workspaces: [
    {
      name: 'lab1',
      firstDate: '2026-12-17',
      lastDate: '2026-12-20',
      usageMs: (18 * 60 + 12) * 60_000,
      amount: '1820.35',
    },
  ],
};

/** 지금 hook이 돌려줄 값과 hook이 받은 옵션. */
let handle: WorkspaceListHandle;
let listOptions: WorkspaceListOptions | undefined;
let renderResult: ReturnType<typeof render>;
let harness: ReturnType<typeof createNavigationHarness>;
let nextRefresh: NextRefresh | null = null;
let sizes: ReadonlyMap<string, WorkspaceSizeOption> | null = SIZES;
let monthUsage: UsageReport | null = MONTH_USAGE;
let strict = false;

function tree(): ReactElement {
  const Wrapper = harness.wrapper;
  const page = (
    <Wrapper>
      <WorkspacePollingContext
        value={{
          // 목록·동작은 가짜 `useWorkspaceList`가 준다. 이 화면이 폴링에서 직접 읽는 것은 다음 새로 고침뿐이다.
          state: initialWorkspacePollingState,
          nextRefresh,
          retry: vi.fn(),
          reload: vi.fn(),
          refreshNow: vi.fn(async () => {}),
        }}
      >
        <WorkspaceSizesContext value={sizes}>
          <LayoutMonthUsageContext value={monthUsage}>
            <WorkspaceListPage />
          </LayoutMonthUsageContext>
        </WorkspaceSizesContext>
      </WorkspacePollingContext>
    </Wrapper>
  );
  return strict ? <StrictMode>{page}</StrictMode> : page;
}

/** 동작 함수는 시작했다고(true) 돌려주고, 진짜 hook처럼 `onActionStarted`를 부른다. */
function startedAction(): (name: string) => boolean {
  return vi.fn((name: string) => {
    listOptions?.onActionStarted?.(name);
    return true;
  });
}

function renderPage(
  patch: Partial<WorkspaceListState>,
  {
    url = '/',
    state = null,
    strictMode = false,
  }: { url?: string; state?: unknown; strictMode?: boolean } = {},
): WorkspaceListHandle {
  handle = {
    state: { ...initialWorkspaceListState, ...patch },
    retry: vi.fn(),
    reload: vi.fn(),
    stop: startedAction(),
    start: startedAction(),
    remove: startedAction(),
    open: startedAction(),
    notifyCreated: vi.fn(),
    notifyDeleted: vi.fn(),
  };
  useWorkspaceListMock.mockImplementation((options) => {
    listOptions = options;
    return handle;
  });
  harness = createNavigationHarness(url, state);
  strict = strictMode;
  renderResult = render(tree());
  return handle;
}

/** 목록을 바꿔 다시 그린다(폴링). */
function updateState(patch: Partial<WorkspaceListState>): void {
  handle = { ...handle, state: { ...handle.state, ...patch } };
  renderResult.rerender(tree());
}

function row(name: string): HTMLElement {
  const header = screen.getByRole('rowheader', {
    name: new RegExp(`^${name}`),
  });
  const tr = header.closest('tr');
  if (tr === null) throw new Error('행이 없다');
  return tr;
}
function rowNames(): string[] {
  return screen
    .getAllByRole('rowheader')
    .map((th) => within(th).getByRole('link').textContent ?? '');
}
function title(): HTMLElement {
  return screen.getByRole('heading', { level: 1, name: 'Workspace' });
}
async function openMenu(name: string): Promise<void> {
  await userEvent.click(
    screen.getByRole('button', { name: `${name} 동작 더 보기` }),
  );
}

afterEach(() => {
  vi.clearAllMocks();
  createMounts = 0;
  listOptions = undefined;
  nextRefresh = null;
  sizes = SIZES;
  monthUsage = MONTH_USAGE;
  strict = false;
});

describe('화면 상태', () => {
  it('처음 불러오는 중: 검색칸·필터가 없다', () => {
    renderPage({});
    expect(title()).toBeInTheDocument();
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('처음 불러오기 실패: 에러 문구와 다시 시도, 검색칸·필터가 없다', async () => {
    renderPage({ load: 'failed', loadError: ErrorCode.NETWORK_ERROR });
    expect(screen.getByRole('alert')).toHaveTextContent(
      ErrorCode.NETWORK_ERROR.message,
    );
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    const retry = screen.getByRole('button', { name: '목록 다시 시도' });
    await userEvent.click(retry);
    expect(handle.retry).toHaveBeenCalled();
    // 버튼이 사라져도 탭 순서를 잃지 않게 제목으로 초점을 옮긴다.
    expect(title()).toHaveFocus();
  });

  it('빈 목록: 안내와 "workspace 만들기" 버튼만 있고 검색칸·필터·표가 없다', () => {
    renderPage({ load: 'ready', items: [] });
    expect(
      screen.getByText(
        '아직 workspace가 없어요. 만들면 브라우저에서 바로 JupyterLab을 열 수 있어요.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'workspace 만들기' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('빈 목록이어도 조건은 URL에 남는다', () => {
    renderPage({ load: 'ready', items: [] }, { url: '/?q=lab&status=failed' });
    expect(harness.location().path).toBe('/?q=lab&status=failed');
  });

  it('표: 기본은 만든 시각 최신순(서버 순서)으로 행을 그린다', () => {
    renderPage({
      load: 'ready',
      items: [
        ws({ name: 'lab2', createdAt: new Date(2026, 11, 18) }),
        ws({ name: 'lab1', createdAt: new Date(2026, 11, 17) }),
      ],
    });
    expect(
      screen.getByRole('table', { name: 'workspace 목록' }),
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['lab2', 'lab1']);
  });

  it('페이지 머리: 제목(한 단계라 브레드크럼 없음), 화면 영역은 제목으로 이름 붙는다', () => {
    renderPage({ load: 'ready', items: [] });
    expect(
      screen.queryByRole('navigation', { name: '위치' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Workspace' })).toContainElement(
      title(),
    );
  });

  // 목록 화면을 떠나 있는 동안 마지막 폴링이 실패했으면, 돌아왔을 때(처음 렌더)부터 안내가 보인다
  // (025 SPEC "갱신 실패 안내는 폴링 상태다").
  it('갱신 실패: 마지막 목록과 안내를 함께 보이고 닫기 버튼은 없다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' })],
      refreshFailed: true,
    });
    expect(row('lab1')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('status')
        .some((el) =>
          el.textContent?.includes(ErrorCode.WORKSPACE_REFRESH_FAILED.message),
        ),
    ).toBe(true);
    expect(
      screen.queryByRole('button', { name: '알림 닫기' }),
    ).not.toBeInTheDocument();
  });

  it('동작 결과 알림 줄은 없다(토스트로 보인다). 갱신 실패 영역만 늘 있다', () => {
    renderPage({ load: 'ready', items: [] });
    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toBeEmptyDOMElement();
  });
});

describe('행', () => {
  // 만든 시각 칸은 지금 시각과의 차이라 Date만 고정한다(폴링·userEvent·waitFor는 실제 타이머를 쓴다).
  const CREATED = new Date(2026, 11, 17, 9, 5).getTime();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(CREATED + 2 * 60 * 60_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('이름·상태·크기·이번 달 사용·만든 시각', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', size: 'medium' })],
    });
    const cells = within(row('lab1')).getAllByRole('cell');
    expect(cells.slice(0, 3).map((cell) => cell.textContent)).toEqual([
      '실행 중',
      'medium 1 vCPU · 2 GiB',
      '1,820.35원 18시간 12분',
    ]);
    // 만든 시각 뒤에는 화면 읽기용 정확한 시각이 붙는다(049).
    expect(cells[3].textContent).toMatch(
      /^2시간 전, \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/,
    );
  });

  it('만든 시각 칸은 화면을 다시 그리지 않아도 1분마다 바뀐다', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(CREATED + 59_000);
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    const createdCell = (): HTMLElement =>
      within(row('lab1')).getAllByRole('cell')[3];
    expect(createdCell()).toHaveTextContent('방금');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(createdCell()).toHaveTextContent('1분 전');
  });

  it('실패면 상태 칸에 배지와 짧은 사유 버튼, 이름 칸은 이름만', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'failed', reason: 'crash_loop' })],
    });
    const el = row('lab1');
    expect(within(el).getAllByRole('cell')[0]).toHaveTextContent(
      '실패 계속 종료됨',
    );
    expect(within(el).getByRole('rowheader')).toHaveTextContent(/^lab1$/);
    await userEvent.click(
      within(el).getByRole('button', { name: 'lab1 실패 사유: 계속 종료됨' }),
    );
    expect(within(el).getByRole('status')).toHaveTextContent(
      '노트북이 계속 종료되고 있어요. 중지했다가 다시 시작해 보세요.',
    );
  });

  it('유휴로 자동 중지됐으면 상태 칸에 안내, 유저가 멈췄으면 없음', async () => {
    renderPage({
      load: 'ready',
      items: [
        ws({
          name: 'lab1',
          status: 'stopped',
          desiredState: 'stopped',
          stopReason: 'idle',
        }),
        ws({
          name: 'lab2',
          status: 'stopped',
          desiredState: 'stopped',
          stopReason: 'user',
        }),
      ],
    });
    expect(within(row('lab1')).getAllByRole('cell')[0]).toHaveTextContent(
      '중지됨 자동 중지',
    );
    expect(within(row('lab1')).getByRole('rowheader')).toHaveTextContent(
      /^lab1$/,
    );
    await userEvent.click(
      within(row('lab1')).getByRole('button', { name: 'lab1 자동 중지 안내' }),
    );
    expect(within(row('lab1')).getByRole('status')).toHaveTextContent(
      '오래 쓰지 않아 자동으로 중지했어요.',
    );
    expect(within(row('lab2')).getAllByRole('cell')[0]).toHaveTextContent(
      /^중지됨$/,
    );
    expect(
      within(row('lab2')).queryByRole('button', { name: /자동 중지 안내/ }),
    ).not.toBeInTheDocument();
  });

  it('사유 버튼에 초점이 있었는데 폴링으로 안내가 사라지면 그 행의 이름 링크로 초점', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'failed', reason: 'crash_loop' })],
    });
    within(row('lab1'))
      .getByRole('button', { name: 'lab1 실패 사유: 계속 종료됨' })
      .focus();
    updateState({ items: [ws({ name: 'lab1' })] });
    expect(
      within(row('lab1')).getByRole('link', { name: 'lab1' }),
    ).toHaveFocus();
  });

  it('초점이 ⓘ에 없으면 안내가 사라져도 초점을 옮기지 않는다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'failed', reason: 'crash_loop' })],
    });
    updateState({ items: [ws({ name: 'lab1' })] });
    expect(document.body).toHaveFocus();
  });

  it('사유 버튼에 초점이 있었는데 행이 사라지면 목록 제목으로(026)', () => {
    renderPage({
      load: 'ready',
      items: [
        ws({ name: 'lab1', status: 'failed', reason: 'crash_loop' }),
        ws({ name: 'lab2' }),
      ],
    });
    within(row('lab1'))
      .getByRole('button', { name: 'lab1 실패 사유: 계속 종료됨' })
      .focus();
    updateState({ items: [ws({ name: 'lab2' })] });
    expect(title()).toHaveFocus();
  });

  it('이번 달 사용: 항목이 없으면 0.00원·0분, 열 머리는 응답의 달', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    expect(within(row('lab2')).getAllByRole('cell')[2]).toHaveTextContent(
      '0.00원 0분',
    );
    expect(
      screen.getByRole('button', { name: '12월 사용' }),
    ).toBeInTheDocument();
  });

  it('사용량을 모르면 사용 칸은 "—", 열 머리는 브라우저 시계의 한국 달', () => {
    monthUsage = null;
    // UTC 1/31 15:30 = 한국 2/1 00:30
    vi.setSystemTime(new Date('2027-01-31T15:30:00.000Z'));
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    expect(within(row('lab1')).getAllByRole('cell')[2]).toHaveTextContent(
      /^—$/,
    );
    expect(
      screen.getByRole('button', { name: '2월 사용' }),
    ).toBeInTheDocument();
  });

  it('크기 목록을 모르면 크기 칸은 이름만', () => {
    sizes = null;
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    expect(within(row('lab1')).getAllByRole('cell')[1]).toHaveTextContent(
      /^small$/,
    );
  });

  it('실행 중: 열기가 주 버튼, 메뉴에 중지·삭제', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    expect(
      screen.getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    ).toBeEnabled();
    await openMenu('lab1');
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['중지', '삭제']);
  });

  it('중지됨: 시작이 주 버튼, 메뉴에 삭제만', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'stopped', desiredState: 'stopped' })],
    });
    expect(screen.getByRole('button', { name: 'lab1 시작' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: /lab1 JupyterLab 열기/ }),
    ).not.toBeInTheDocument();
    await openMenu('lab1');
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['삭제']);
  });

  it('처리 중인 항목만 주 버튼·메뉴 항목이 꺼진다', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
      busy: ['lab1'],
    });
    expect(
      screen.getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'lab2 JupyterLab 열기, 새 탭' }),
    ).toBeEnabled();
    await openMenu('lab1');
    for (const item of screen.getAllByRole('menuitem')) {
      expect(item).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('누르면 그 이름으로 hook에 올린다', async () => {
    renderPage({
      load: 'ready',
      items: [
        ws({ name: 'lab1' }),
        ws({ name: 'lab2', status: 'stopped', desiredState: 'stopped' }),
      ],
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    );
    await openMenu('lab1');
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 중지' }));
    await userEvent.click(screen.getByRole('button', { name: 'lab2 시작' }));
    expect(handle.open).toHaveBeenCalledWith('lab1');
    expect(handle.stop).toHaveBeenCalledWith('lab1');
    expect(handle.start).toHaveBeenCalledWith('lab2');
  });
});

describe('검색·필터', () => {
  const items = [
    ws({ name: 'Lab-A' }),
    ws({ name: 'b-lab' }),
    ws({ name: 'other', status: 'failed' }),
  ];

  it('URL 조건으로 거르고, "N개 중 M개"를 보인다', () => {
    renderPage({ load: 'ready', items }, { url: '/?q=LAB' });
    expect(
      screen.getByRole('searchbox', { name: '이름으로 검색' }),
    ).toHaveValue('LAB');
    expect(rowNames()).toEqual(['Lab-A', 'b-lab']);
    expect(screen.getByText('3개 중 2개')).toBeInTheDocument();
  });

  it('기본 조건이면 개수를 보이지 않는다', () => {
    renderPage({ load: 'ready', items });
    expect(screen.queryByText(/개 중/)).not.toBeInTheDocument();
  });

  it('입력·필터를 고르면 바로 거르고 URL을 replace로 고친다', async () => {
    renderPage({ load: 'ready', items }, { url: '/usage' });
    act(() => harness.go('/'));
    await userEvent.type(screen.getByRole('searchbox'), 'lab');
    expect(rowNames()).toEqual(['Lab-A', 'b-lab']);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: '상태' }),
      '실패',
    );
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
    expect(harness.location().path).toBe('/?q=lab&status=failed');
    // 글자마다 방문 기록이 쌓이지 않았다: 한 번 뒤로 가면 이전 화면이다.
    act(() => harness.go(-1));
    expect(harness.location().path).toBe('/usage');
  });

  it('거른 결과 없음: 안내 문장만, 조건 지우기는 조건 줄에(초점은 검색칸으로, 정렬은 남김)', async () => {
    renderPage(
      { load: 'ready', items },
      { url: '/?q=zzz&status=running&sort=name' },
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const empty = screen.getByText('조건에 맞는 workspace가 없어요.');
    expect(empty.parentElement).not.toContainElement(
      screen.getByRole('button', { name: '조건 지우기' }),
    );
    expect(screen.getAllByRole('button', { name: '조건 지우기' })).toHaveLength(
      1,
    );
    await userEvent.click(screen.getByRole('button', { name: '조건 지우기' }));
    expect(harness.location().path).toBe('/?sort=name');
    expect(rowNames()).toEqual(['Lab-A', 'b-lab', 'other']);
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('조건이 걸리고 결과가 있어도 조건 지우기가 보인다', () => {
    renderPage({ load: 'ready', items }, { url: '/?status=failed' });
    expect(
      screen.getByRole('button', { name: '조건 지우기' }),
    ).toBeInTheDocument();
  });

  it('크기 필터: API 순서 뒤에 목록에만 있는 크기, 고르면 거르고 URL에 쓴다', async () => {
    renderPage({
      load: 'ready',
      items: [
        ws({ name: 'a', size: 'medium' }),
        ws({ name: 'b', size: 'old' }),
        ws({ name: 'c' }),
      ],
    });
    const size = screen.getByRole('combobox', { name: '인스턴스 유형' });
    expect(
      within(size)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['모든 인스턴스 유형', ...SIZES.keys(), 'old']);
    await userEvent.selectOptions(size, 'medium');
    expect(rowNames()).toEqual(['a']);
    expect(harness.location().path).toBe('/?size=medium');
    expect(screen.getByText('3개 중 1개')).toBeInTheDocument();
  });

  it('URL의 모르는 크기는 크기 목록과 목록을 받은 뒤 지운다', () => {
    renderPage({ load: 'ready', items }, { url: '/?q=lab&size=gone' });
    expect(harness.location().path).toBe('/?q=lab');
    expect(screen.getByRole('combobox', { name: '인스턴스 유형' })).toHaveValue(
      '',
    );
  });

  it('목록에만 있는 옛 크기는 지우지 않는다', () => {
    renderPage(
      { load: 'ready', items: [ws({ name: 'a', size: 'old' })] },
      { url: '/?size=old' },
    );
    expect(harness.location().path).toBe('/?size=old');
    expect(rowNames()).toEqual(['a']);
  });

  it('크기 목록을 모르면(실패) 판정하지 않는다', () => {
    sizes = null;
    renderPage({ load: 'ready', items }, { url: '/?size=gone' });
    expect(harness.location().path).toBe('/?size=gone');
    expect(screen.getByRole('combobox', { name: '인스턴스 유형' })).toHaveValue(
      'gone',
    );
  });

  it('틀린 status는 URL에서 지우고 전체로 보인다', () => {
    renderPage({ load: 'ready', items }, { url: '/?status=bogus' });
    expect(harness.location().path).toBe('/');
    expect(screen.getByRole('combobox', { name: '상태' })).toHaveValue('all');
  });
});

describe('삭제 모달', () => {
  async function openDelete(name = 'lab1'): Promise<void> {
    await openMenu(name);
    await userEvent.click(
      screen.getByRole('menuitem', { name: `${name} 삭제` }),
    );
  }
  function dialog(): HTMLElement {
    return screen.getByRole('dialog', { name: 'workspace 삭제' });
  }

  it('메뉴의 삭제는 모달만 연다(요청 없음). 이름·크기를 보이고 입력칸에 초점', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', size: 'medium' })],
    });
    await openDelete();
    expect(handle.remove).not.toHaveBeenCalled();
    expect(within(dialog()).getByText('medium')).toBeInTheDocument();
    expect(within(dialog()).getByRole('textbox')).toHaveFocus();
  });

  it('이름을 입력하고 삭제: 모달을 닫고 요청, 초점은 모달이 닫힌 뒤 그 행 이름 칸', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    // 브라우저는 모달이 열린 동안 바깥(inert)에 초점을 줄 수 없다. jsdom은 그렇지 않으므로
    // onActionStarted를 부르지 않는 remove로 닫힌 뒤의 초점 옮김만 본다.
    handle.remove = vi.fn(() => true);
    updateState({});
    await openDelete();
    await userEvent.type(within(dialog()).getByRole('textbox'), 'lab1{Enter}');
    expect(handle.remove).toHaveBeenCalledWith('lab1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(row('lab1')).getByText('lab1')).toHaveFocus();
  });

  it('취소: 요청 없이 닫고 `⋯` 버튼으로 초점', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    await openDelete();
    await userEvent.click(
      within(dialog()).getByRole('button', { name: '취소' }),
    );
    expect(handle.remove).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    ).toHaveFocus();
  });

  it('삭제가 시작되지 않으면 `⋯` 버튼으로 초점', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    handle.remove = vi.fn(() => false);
    updateState({});
    await openDelete();
    await userEvent.type(within(dialog()).getByRole('textbox'), 'lab1{Enter}');
    expect(handle.remove).toHaveBeenCalledWith('lab1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    ).toHaveFocus();
  });

  it('취소할 때 그 행이 필터에서 빠져 있으면 목록 제목으로 초점', async () => {
    renderPage(
      { load: 'ready', items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })] },
      { url: '/?status=running' },
    );
    await openDelete();
    updateState({
      items: [ws({ name: 'lab1', status: 'failed' }), ws({ name: 'lab2' })],
    });
    await userEvent.click(
      within(dialog()).getByRole('button', { name: '취소' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(title()).toHaveFocus();
  });

  it('열린 동안 삭제가 꺼지면(처리 중) 삭제 버튼을 끄고 안내한다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    await openDelete();
    await userEvent.type(within(dialog()).getByRole('textbox'), 'lab1');
    updateState({ busy: ['lab1'] });
    expect(
      within(dialog()).getByRole('button', { name: 'lab1 삭제' }),
    ).toBeDisabled();
    expect(
      within(dialog()).getByText('지금은 삭제할 수 없는 상태예요.'),
    ).toBeInTheDocument();
  });

  it('열린 동안 항목이 사라지면 닫고 목록 제목으로 초점', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    await openDelete();
    updateState({ items: [ws({ name: 'lab2' })] });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(title()).toHaveFocus();
  });

  it('다시 열면 입력이 비어 있다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    await openDelete();
    await userEvent.type(within(dialog()).getByRole('textbox'), 'lab');
    await userEvent.click(
      within(dialog()).getByRole('button', { name: '취소' }),
    );
    await openDelete();
    expect(within(dialog()).getByRole('textbox')).toHaveValue('');
  });
});

describe('초점', () => {
  it('동작이 시작되면 꺼질 버튼 대신 그 행의 이름 칸으로 옮긴다', async () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1', status: 'stopped', desiredState: 'stopped' })],
    });
    await userEvent.click(screen.getByRole('button', { name: 'lab1 시작' }));
    expect(within(row('lab1')).getByText('lab1')).toHaveFocus();
  });

  it('다시 시도처럼 화면 밖에서 시작된 동작도 그 행으로 옮긴다', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    title().focus();
    act(() => listOptions?.onActionStarted?.('lab1'));
    expect(within(row('lab1')).getByText('lab1')).toHaveFocus();
  });

  it('그 행이 표에 없으면(필터에서 빠짐) 초점을 그대로 둔다', () => {
    renderPage(
      { load: 'ready', items: [ws({ name: 'lab1' }), ws({ name: 'x' })] },
      { url: '/?q=x' },
    );
    title().focus();
    act(() => listOptions?.onActionStarted?.('lab1'));
    expect(title()).toHaveFocus();
  });

  it('동작이 시작되지 않으면(팝업 차단 등) 초점을 그대로 둔다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    handle.open = vi.fn(() => false);
    updateState({});
    const button = screen.getByRole('button', {
      name: 'lab1 JupyterLab 열기, 새 탭',
    });
    await userEvent.click(button);
    expect(button).toHaveFocus();
  });

  it('초점이 있던 행이 사라지면 목록 제목으로 옮긴다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    within(row('lab1')).getByText('lab1').focus();
    updateState({ items: [ws({ name: 'lab2' })] });
    expect(title()).toHaveFocus();
  });

  it('초점이 있던 행이 필터에서 빠져도 목록 제목으로 옮긴다', () => {
    renderPage(
      { load: 'ready', items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })] },
      { url: '/?status=running' },
    );
    within(row('lab1')).getByText('lab1').focus();
    updateState({
      items: [ws({ name: 'lab1', status: 'failed' }), ws({ name: 'lab2' })],
    });
    expect(title()).toHaveFocus();
  });

  it('초점이 행에 들어간 적 없이 body에 있으면 행이 사라져도 옮기지 않는다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    expect(document.activeElement).toBe(document.body);
    updateState({ items: [ws({ name: 'lab2' })] });
    expect(document.activeElement).toBe(document.body);
  });

  it('행에 있던 초점이 빈 곳으로 빠져나간 뒤에는 행이 사라져도 옮기지 않는다', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    const name = within(row('lab1')).getByText('lab1');
    name.focus();
    name.blur();
    expect(document.activeElement).toBe(document.body);
    updateState({ items: [] });
    expect(document.activeElement).toBe(document.body);
  });

  it('초점이 다른 행에 있으면 행이 사라져도 옮기지 않는다', () => {
    renderPage({
      load: 'ready',
      items: [ws({ name: 'lab1' }), ws({ name: 'lab2' })],
    });
    const other = screen.getByRole('button', {
      name: 'lab2 JupyterLab 열기, 새 탭',
    });
    within(row('lab1')).getByText('lab1').focus();
    other.focus();
    updateState({ items: [ws({ name: 'lab2' })] });
    expect(other).toHaveFocus();
  });
});

describe('상세에서 삭제하고 옴', () => {
  const DELETED = { deletedWorkspace: 'lab1' };

  it('삭제 성공 토스트를 한 번 띄우고 제목에 초점, state를 지운다(경로·쿼리·조건은 그대로)', () => {
    const { notifyDeleted } = renderPage(
      { load: 'ready', items: [ws({ name: 'lab2' })] },
      { url: '/?q=lab&status=running', state: DELETED },
    );
    expect(notifyDeleted).toHaveBeenCalledTimes(1);
    expect(notifyDeleted).toHaveBeenCalledWith('lab1');
    expect(title()).toHaveFocus();
    expect(harness.location()).toEqual({
      path: '/?q=lab&status=running',
      state: null,
    });
    expect(screen.getByRole('searchbox')).toHaveValue('lab');
    expect(screen.getByRole('combobox', { name: '상태' })).toHaveValue(
      'running',
    );
    // 폴링으로 다시 그려도 다시 띄우지 않는다.
    updateState({ items: [ws({ name: 'lab2' }), ws({ name: 'lab3' })] });
    expect(notifyDeleted).toHaveBeenCalledTimes(1);
  });

  it('StrictMode에서도 한 번만 띄운다', () => {
    const { notifyDeleted } = renderPage(
      { load: 'ready', items: [] },
      { state: DELETED, strictMode: true },
    );
    expect(notifyDeleted).toHaveBeenCalledTimes(1);
    expect(harness.location().state).toBeNull();
  });

  it('목록을 아직 불러오는 중이어도 띄운다', () => {
    const { notifyDeleted } = renderPage({}, { state: DELETED });
    expect(notifyDeleted).toHaveBeenCalledWith('lab1');
    expect(title()).toHaveFocus();
  });

  it('state가 없거나 모양이 다르면 아무것도 하지 않는다', () => {
    for (const state of [
      null,
      { deletedWorkspace: 1 },
      { workspaceFilter: true },
    ]) {
      const { notifyDeleted } = renderPage(
        { load: 'ready', items: [] },
        { state },
      );
      expect(notifyDeleted).not.toHaveBeenCalled();
      expect(title()).not.toHaveFocus();
      renderResult.unmount();
    }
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

  it('빈 목록의 "workspace 만들기"도 대화상자를 열고, 닫으면 머리의 만들기 버튼에 초점', async () => {
    renderPage({ load: 'ready', items: [] });
    await userEvent.click(
      screen.getByRole('button', { name: 'workspace 만들기' }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => createProps().onClose());
    expect(createButton()).toHaveFocus();
  });

  it('누르면 대화상자를 연다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'lab1' })] });
    await userEvent.click(createButton());
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('만들기 성공: 닫고 목록을 다시 읽고, 만든 이름으로 토스트, 만들기 버튼에 초점', async () => {
    renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    createButton().blur();
    act(() => createProps().onCreated('lab1'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(handle.reload).toHaveBeenCalledTimes(1);
    expect(handle.notifyCreated).toHaveBeenCalledWith('lab1');
    expect(createButton()).toHaveFocus();
  });

  it('닫기: 목록을 다시 읽지 않고 만들기 버튼에 초점. 두 번 불려도 같다', async () => {
    renderPage({ load: 'ready', items: [] });
    await userEvent.click(createButton());
    createButton().blur();
    act(() => {
      createProps().onClose();
      createProps().onClose();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(handle.reload).not.toHaveBeenCalled();
    expect(handle.notifyCreated).not.toHaveBeenCalled();
    expect(createButton()).toHaveFocus();
  });

  it('결과 모름: 대화상자는 열어 둔 채 목록을 다시 읽는다', async () => {
    renderPage({ load: 'ready', items: [] });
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

describe('안내 띠(049, 050)', () => {
  const ITEMS = [
    '오래 쓰지 않으면 자동으로 중지돼요',
    '실행 한도를 넘으면 자리가 날 때 자동으로 시작돼요',
    '중지해도 파일은 남아요',
  ];
  const NOTICE = `${ITEMS.join('')}요금 보기`;

  function notice(): HTMLElement {
    const link = screen.getByRole('link', { name: '요금 보기' });
    const band = link.parentElement;
    if (band === null) throw new Error('안내 띠가 없다');
    return band;
  }

  it('세 항목을 한 줄에 하나씩 목록으로 두고, 핵심 말을 굵게 한다(050)', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'w1' })] });
    const items = within(within(notice()).getByRole('list')).getAllByRole(
      'listitem',
    );
    expect(items.map((item) => item.textContent)).toEqual(ITEMS);
    expect(
      items.map((item) => item.querySelector('strong')?.textContent),
    ).toEqual(['자동으로 중지', '자리가 날 때 자동으로 시작', '파일은 남아요']);
  });

  it('목록이 있으면 조건 줄 위에 있고, "요금 보기"는 요금 화면으로 간다', async () => {
    renderPage({ load: 'ready', items: [ws({ name: 'w1' })] });
    expect(notice()).toHaveTextContent(NOTICE);
    expect(notice()).not.toHaveAttribute('role');
    const search = screen.getByRole('searchbox', { name: '이름으로 검색' });
    expect(
      notice().compareDocumentPosition(search) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: '요금 보기' }));
    expect(harness.location().path).toBe('/pricing');
  });

  it('빈 목록이면 빈 목록 안내 위에 있다', () => {
    renderPage({ load: 'ready', items: [] });
    const empty = screen.getByText(/아직 workspace가 없어요/);
    expect(
      notice().compareDocumentPosition(empty) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each<[string, Partial<WorkspaceListState>]>([
    ['불러오는 중', { load: 'loading' }],
    [
      '처음 불러오기 실패',
      { load: 'failed', loadError: ErrorCode.NETWORK_ERROR },
    ],
  ])('%s에는 없다', (_, patch) => {
    renderPage(patch);
    expect(screen.queryByRole('link', { name: '요금 보기' })).toBeNull();
  });

  it('표 아래 "실행 여유와 요금" 카드는 없다', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'w1' })] });
    expect(
      screen.queryByRole('region', { name: '실행 여유와 요금' }),
    ).toBeNull();
    expect(screen.queryByText(/지금 더 실행할 수 있어요/)).toBeNull();
  });
});

describe('새로 고침 표시(049)', () => {
  it('조건 줄 끝에 "자동 새로 고침"을 보이고 간격은 막대 시간으로만, 요청 중에도 글자를 남긴다', () => {
    nextRefresh = { at: Date.now(), delayMs: 30_000 };
    renderPage({ load: 'ready', items: [ws({ name: 'w1' })] });
    expect(screen.getByText('자동 새로 고침')).toBeInTheDocument();
    expect(screen.queryByText(/초마다/)).toBeNull();
    expect(renderResult.container.querySelector('[data-counting]')).toHaveStyle(
      {
        '--drain-duration': '30000ms',
      },
    );

    nextRefresh = null;
    updateState({});
    expect(screen.getByText('자동 새로 고침')).toBeInTheDocument();

    nextRefresh = { at: Date.now(), delayMs: 5_000 };
    updateState({});
    expect(screen.getByText('자동 새로 고침')).toBeInTheDocument();
    expect(renderResult.container.querySelector('[data-counting]')).toHaveStyle(
      {
        '--drain-duration': '5000ms',
      },
    );
  });

  it('아직 예약된 적이 없으면 글자가 없다', () => {
    renderPage({ load: 'ready', items: [ws({ name: 'w1' })] });
    expect(screen.queryByText(/자동 새로 고침/)).toBeNull();
  });

  it('빈 목록에는 조건 줄이 없어 보이지 않는다', () => {
    nextRefresh = { at: Date.now(), delayMs: 30_000 };
    renderPage({ load: 'ready', items: [] });
    expect(screen.queryByText(/자동 새로 고침/)).toBeNull();
  });
});

/**
 * 브라우저처럼 초점을 가진 노드를 옮기면 초점을 잃게 한다(jsdom은 잃지 않는다). 떼어 낸 뒤 blur해서 본문으로
 * 보내고 다시 넣는다. React가 커밋 뒤 초점을 되돌리는지 본다(040 plan.md "변경: 초점 되돌리기 코드를 두지 않는다").
 */
function loseFocusOnMove(): void {
  const dropFocus = (node: Node): void => {
    const active = document.activeElement;
    if (
      node.isConnected &&
      active instanceof HTMLElement &&
      node.contains(active)
    ) {
      node.parentNode?.removeChild(node);
      active.blur();
    }
  };
  const insertBefore = Node.prototype.insertBefore;
  vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function <
    T extends Node,
  >(this: Node, node: T, child: Node | null): T {
    dropFocus(node);
    return insertBefore.call(this, node, child) as T;
  });
  const appendChild = Node.prototype.appendChild;
  vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function <
    T extends Node,
  >(this: Node, node: T): T {
    dropFocus(node);
    return appendChild.call(this, node) as T;
  });
}

describe('정렬(040)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const items = [
    ws({ name: 'lab-a', createdAt: new Date(2026, 11, 19) }),
    ws({
      name: 'lab-b',
      status: 'stopped',
      desiredState: 'stopped',
      createdAt: new Date(2026, 11, 18),
    }),
    ws({ name: 'lab-c', status: 'failed', createdAt: new Date(2026, 11, 17) }),
  ];

  it('상태 머리를 누르면 실패가 먼저, aria-sort가 옮겨 가고 URL에 replace로 쓴다', async () => {
    renderPage({ load: 'ready', items });
    expect(rowNames()).toEqual(['lab-a', 'lab-b', 'lab-c']);
    await userEvent.click(screen.getByRole('button', { name: '상태' }));
    expect(rowNames()).toEqual(['lab-c', 'lab-a', 'lab-b']);
    expect(screen.getByRole('columnheader', { name: '상태' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    expect(
      screen.getByRole('columnheader', { name: '만든 시각' }),
    ).not.toHaveAttribute('aria-sort');
    expect(harness.location().path).toBe('/?sort=status');
    expect(screen.getByRole('button', { name: '상태' })).toHaveFocus();
  });

  it('URL 정렬로 그리고 검색과 함께 쓴다', () => {
    renderPage({ load: 'ready', items }, { url: '/?sort=-name&q=lab-' });
    expect(rowNames()).toEqual(['lab-c', 'lab-b', 'lab-a']);
  });

  it('이번 달 사용 머리는 금액 큰 것부터', async () => {
    monthUsage = {
      ...MONTH_USAGE,
      workspaces: [
        {
          name: 'cheap',
          firstDate: '2026-12-20',
          lastDate: '2026-12-20',
          usageMs: 60_000,
          amount: '9.00',
        },
        {
          name: 'big',
          firstDate: '2026-12-20',
          lastDate: '2026-12-20',
          usageMs: 60_000,
          amount: '100.00',
        },
      ],
    };
    renderPage({
      load: 'ready',
      items: [
        ws({ name: 'cheap', createdAt: new Date(2026, 11, 19) }),
        ws({ name: 'big', createdAt: new Date(2026, 11, 18) }),
      ],
    });
    expect(rowNames()).toEqual(['cheap', 'big']);
    await userEvent.click(screen.getByRole('button', { name: '12월 사용' }));
    expect(rowNames()).toEqual(['big', 'cheap']);
    expect(harness.location().path).toBe('/?sort=-usage');
  });

  it('폴링으로 행 순서가 바뀌어 초점을 가진 행이 옮겨져도 초점이 남는다(React가 되돌린다)', () => {
    renderPage(
      { load: 'ready', items: [ws({ name: 'a' }), ws({ name: 'b' })] },
      { url: '/?sort=status' },
    );
    expect(rowNames()).toEqual(['a', 'b']);
    const link = within(row('a')).getByRole('link', { name: 'a' });
    link.focus();
    loseFocusOnMove();
    // b가 실패해 앞으로 온다(React는 a의 행을 뒤로 옮긴다).
    updateState({
      items: [ws({ name: 'a' }), ws({ name: 'b', status: 'failed' })],
    });
    expect(rowNames()).toEqual(['b', 'a']);
    expect(link).toHaveFocus();
  });
});

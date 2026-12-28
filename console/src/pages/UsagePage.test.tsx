import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import { useUsage, type UsageHandle } from '../hooks/useUsage';
import type { UsageMonth, UsageReport } from '../types/usage';
import { UsagePage } from './UsagePage';

vi.mock('../hooks/useUsage', () => ({ useUsage: vi.fn() }));
const useUsageMock = vi.mocked(useUsage);

const december: UsageMonth = { year: 2026, month: 12 };
const HOUR_MS = 3_600_000;

function report(): UsageReport {
  const days = Array.from({ length: 31 }, (_, index) => ({
    date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    usageMs: 0,
    amount: '0.00',
  }));
  days[1] = { date: '2026-12-02', usageMs: 1.5 * HOUR_MS, amount: '1234.50' };
  days[2] = { date: '2026-12-03', usageMs: 30_000, amount: '0.40' };
  return {
    month: december,
    // 일별·workspace별 합과 1원 미만으로 다를 수 있다. 화면은 서버 값을 그대로 보인다.
    total: { usageMs: 1.5 * HOUR_MS + 30_000, amount: '1234.91' },
    days,
    workspaces: [
      {
        name: 'lab',
        firstDate: '2026-12-02',
        lastDate: '2026-12-02',
        usageMs: 1.5 * HOUR_MS,
        amount: '1234.50',
      },
      {
        name: 'lab',
        firstDate: '2026-12-03',
        lastDate: '2026-12-03',
        usageMs: 30_000,
        amount: '0.40',
      },
    ],
  };
}

function emptyReport(): UsageReport {
  const base = report();
  return {
    ...base,
    total: { usageMs: 0, amount: '0.00' },
    days: base.days.map((day) => ({ ...day, usageMs: 0, amount: '0.00' })),
    workspaces: [],
  };
}

function renderPage(overrides: Partial<UsageHandle>): UsageHandle {
  const handle: UsageHandle = {
    view: { status: 'loading', key: 'k', month: december },
    visibleMonth: december,
    canGoPrev: true,
    canGoNext: false,
    nextIsLast: false,
    goPrev: vi.fn(),
    goNext: vi.fn(),
    reload: vi.fn(),
    // 쿼터 영역은 기본으로 준비 중(문구가 월 사용량의 "불러오는 중…"과 겹치지 않게).
    quota: { state: { status: 'notReady' }, retry: vi.fn() },
    ...overrides,
  };
  useUsageMock.mockReturnValue(handle);
  render(<UsagePage />);
  return handle;
}

/** 차트(화면 읽기 도구에서 숨긴 영역)가 그려졌는가. role로 찾을 수 없어 속성으로 본다. */
function hasChart(): boolean {
  return document.body.querySelector('[aria-hidden="true"]') !== null;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('UsagePage', () => {
  it('불러오는 중: 페이지 머리(제목 "사용량", 한 단계라 브레드크럼 없음), 월 사용량 머리의 달 이동 줄과 안내', () => {
    renderPage({});
    expect(
      screen.getByRole('heading', { level: 1, name: '사용량' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: '위치' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '월 사용량' })).toHaveTextContent(
      '2026년 12월',
    );
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새로 고침' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '다음 달' })).toBeDisabled();
  });

  it('실패: 에러 문구와 다시 시도, 누르면 다시 부르고 초점은 영역 제목 "월 사용량"', async () => {
    const handle = renderPage({
      view: {
        status: 'error',
        key: 'k',
        month: december,
        error: ErrorCode.NETWORK_ERROR,
      },
    });
    const notices = screen.getAllByRole('status');
    expect(
      notices.some((node) =>
        node.textContent?.includes(ErrorCode.NETWORK_ERROR.message),
      ),
    ).toBe(true);
    await userEvent.click(
      screen.getByRole('button', { name: '사용량 다시 시도' }),
    );
    expect(handle.reload).toHaveBeenCalledOnce();
    expect(
      screen.getByRole('heading', { level: 2, name: '월 사용량' }),
    ).toHaveFocus();
  });

  it('실패 상태에서도 달을 옮길 수 있다', async () => {
    const handle = renderPage({
      view: {
        status: 'error',
        key: 'k',
        month: december,
        error: ErrorCode.UNKNOWN_ERROR,
      },
    });
    await userEvent.click(screen.getByRole('button', { name: '이전 달' }));
    expect(handle.goPrev).toHaveBeenCalledOnce();
  });

  it('표시: 월 합계·날짜별 값·workspace별 합계를 서버 값 그대로', () => {
    renderPage({ view: { status: 'ready', key: 'k', report: report() } });

    const summary = screen.getByRole('region', { name: '월 합계' });
    expect(summary).toHaveTextContent('1시간 30분');
    expect(summary).toHaveTextContent('1,234.91원');
    expect(summary).toHaveTextContent('최근 사용량은 몇 분 늦게 반영돼요.');
    expect(summary).not.toHaveTextContent('UTC');

    const [dailyTable, workspaceTable] = screen.getAllByRole('table');
    const dailyRows = within(dailyTable).getAllByRole('row').slice(1);
    // 쓴 날만 줄로 둔다.
    expect(dailyRows.map((row) => row.textContent)).toEqual([
      '12월 2일1시간 30분1,234.50원',
      '12월 3일1분 미만0.40원',
    ]);
    expect(screen.getByText('날짜별 값 보기')).toBeInTheDocument();

    // 같은 이름은 합치지 않고 기간으로 구분한다.
    const workspaceRows = within(workspaceTable).getAllByRole('row').slice(1);
    expect(workspaceRows.map((row) => row.textContent)).toEqual([
      'lab12월 2일1시간 30분1,234.50원100%',
      'lab12월 3일1분 미만0.40원1% 미만',
    ]);
    expect(
      within(workspaceTable)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['이름', '기간', '사용 시간', '금액', '비중']);
    // 날짜별 값 보기는 차트 카드(월 합계) 안에 있다(053).
    expect(summary).toContainElement(screen.getByText('날짜별 값 보기'));
    expect(screen.queryByText('불러오는 중…')).not.toBeInTheDocument();
    expect(hasChart()).toBe(true);
  });

  it('빈 달: 합계 0과 안내 하나', () => {
    renderPage({ view: { status: 'ready', key: 'k', report: emptyReport() } });
    expect(screen.getByRole('region', { name: '월 합계' })).toHaveTextContent(
      '0.00원',
    );
    // 차트 자리(차트 카드 안)에 문장 하나(053).
    expect(screen.getByRole('region', { name: '월 합계' })).toHaveTextContent(
      '이 달에는 사용량이 없어요.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('날짜별 값 보기')).not.toBeInTheDocument();
    expect(hasChart()).toBe(false);
  });

  it('달을 모르면 제목은 "사용량"·"월 사용량"이고 달 글자는 비며 이동 버튼이 꺼진다', () => {
    renderPage({
      view: { status: 'loading', key: 'k', month: null },
      visibleMonth: null,
      canGoPrev: false,
    });
    expect(
      screen.getByRole('heading', { level: 1, name: '사용량' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: '월 사용량' }),
    ).not.toHaveTextContent('UTC');
    expect(screen.getByRole('button', { name: '이전 달' })).toBeDisabled();
  });

  it.each([
    ['불러오는 중', { status: 'loading', key: 'k', month: december }],
    [
      '실패',
      {
        status: 'error',
        key: 'k',
        month: december,
        error: ErrorCode.NETWORK_ERROR,
      },
    ],
    ['표시', { status: 'ready', key: 'k', report: report() }],
  ] as const)(
    '%s: 달 이동 줄은 "월 사용량" 영역 머리에만 있고 페이지 머리에는 없다',
    (_label, view) => {
      renderPage({ view });
      const month = screen.getByRole('region', { name: '월 사용량' });
      expect(month).toHaveTextContent('2026년 12월');
      for (const name of ['이전 달', '다음 달', '새로 고침']) {
        expect(within(month).getByRole('button', { name })).toBeInTheDocument();
      }
      // 쿼터가 준비 중이면 버튼이 없으므로, 화면의 버튼은 모두 월 사용량 영역 안이다.
      expect(screen.getAllByRole('button')).toEqual(
        within(month).getAllByRole('button'),
      );
    },
  );

  it('쿼터 영역은 월 사용량 영역 밖이고 그 앞에 온다', () => {
    renderPage({});
    const quota = screen.getByRole('region', { name: '지금 실행 중인 자원' });
    const month = screen.getByRole('region', { name: '월 사용량' });
    expect(month).not.toContainElement(quota);
    expect(
      quota.compareDocumentPosition(month) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('제목 단계: 사용량(h1) → 지금 실행 중인 자원·월 사용량(h2) → 월 합계·workspace별 합계(h3)', () => {
    renderPage({ view: { status: 'ready', key: 'k', report: report() } });
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['지금 실행 중인 자원', '월 사용량']);
    const month = screen.getByRole('region', { name: '월 사용량' });
    expect(
      within(month)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['월 합계', 'workspace별 합계']);
  });

  it.each([
    [
      '불러오는 중이면 돈다',
      { status: 'loading', key: 'k', month: december },
      'true',
    ],
    [
      '값을 받으면 멈춘다',
      { status: 'ready', key: 'k', report: report() },
      'false',
    ],
  ] as const)('새로 고침 아이콘: %s(044)', (_, view, spinning) => {
    renderPage({ view });
    expect(
      screen.getByRole('button', { name: '새로 고침' }).querySelector('svg'),
    ).toHaveAttribute('data-spinning', spinning);
  });

  it('새로 고침·다음 달은 hook에 올린다', async () => {
    const handle = renderPage({
      view: { status: 'ready', key: 'k', report: report() },
      canGoNext: true,
    });
    await userEvent.click(screen.getByRole('button', { name: '새로 고침' }));
    await userEvent.click(screen.getByRole('button', { name: '다음 달' }));
    expect(handle.reload).toHaveBeenCalledOnce();
    expect(handle.goNext).toHaveBeenCalledOnce();
  });

  it('다음 달이 마지막이면 누를 때 초점을 이전 달로 옮긴다', async () => {
    renderPage({
      view: { status: 'ready', key: 'k', report: report() },
      canGoNext: true,
      nextIsLast: true,
    });
    await userEvent.click(screen.getByRole('button', { name: '다음 달' }));
    expect(screen.getByRole('button', { name: '이전 달' })).toHaveFocus();
  });
});

describe('지금 실행 중인 자원', () => {
  const quota = {
    workspaces: { used: 3, limit: 10 },
    cpuMillicores: { used: 1000, limit: 2000 },
    memoryBytes: { used: 2 * 1024 ** 3, limit: 4 * 1024 ** 3 },
  };

  it('월 사용량이 불러오는 중이어도 쿼터 카드를 보인다', () => {
    renderPage({
      quota: { state: { status: 'ready', quota }, retry: vi.fn() },
    });
    const region = screen.getByRole('region', { name: '지금 실행 중인 자원' });
    expect(within(region).getAllByRole('listitem')).toHaveLength(3);
    expect(region).toHaveTextContent('3 / 10개');
  });

  it('월 사용량이 실패해도 쿼터는 따로 보이고, 쿼터 다시 시도는 쿼터만 부른다', async () => {
    const retry = vi.fn();
    const handle = renderPage({
      view: {
        status: 'error',
        key: 'k',
        month: december,
        error: ErrorCode.NETWORK_ERROR,
      },
      quota: { state: { status: 'failed' }, retry },
    });
    expect(screen.getByText('쿼터를 불러오지 못했어요')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: '쿼터 다시 시도' }),
    );
    expect(retry).toHaveBeenCalledTimes(1);
    expect(handle.reload).not.toHaveBeenCalled();
  });
});

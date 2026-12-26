import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMe } from '../data/authRepository';
import { getQuota } from '../data/quotaRepository';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  listWorkspaces,
  listWorkspaceSizes,
} from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { useToastContext } from '../hooks/useToastContext';
import { useLayoutMonthUsageContext } from '../hooks/useLayoutMonthUsageContext';
import { useQuotaContext } from '../hooks/useQuotaContext';
import { useWorkspacePollingContext } from '../hooks/useWorkspacePollingContext';
import { useWorkspacePricesContext } from '../hooks/useWorkspacePricesContext';
import { useWorkspaceSizesContext } from '../hooks/useWorkspaceSizesContext';
import { setWideLayout } from '../test/matchMedia';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { ConsoleLayoutPage } from './ConsoleLayoutPage';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
  listWorkspaceSizes: vi.fn(),
}));
vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/authRepository', () => ({ getMe: vi.fn() }));
vi.mock('../data/quotaRepository', () => ({ getQuota: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const sizesMock = vi.mocked(listWorkspaceSizes);
const usageMock = vi.mocked(getUsage);
const meMock = vi.mocked(getMe);
const quotaMock = vi.mocked(getQuota);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

function ws(name: string, status: WorkspaceStatus, size = 'small'): Workspace {
  return {
    name,
    type: 'notebook',
    size,
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

/** 본문 라우트: 폴링 Context에서 목록 수를 읽어 레이아웃과 같은 데이터를 쓰는지 본다. */
function ListBody(): string {
  const { state } = useWorkspacePollingContext();
  return `본문 ${state.items.length}개`;
}

/** 본문 라우트: 쿼터 Context를 읽어 레이아웃과 같은 값을 쓰는지 본다. */
function QuotaBody(): string {
  const { state } = useQuotaContext();
  return state.status === 'ready'
    ? `본문 쿼터 ${state.quota.workspaces.used}`
    : `본문 쿼터 ${state.status}`;
}

/** 본문 라우트: 단가 Context와 토스트 Context를 읽고 쓴다. */
function ToastBody(): ReactElement {
  const prices = useWorkspacePricesContext();
  const sizes = useWorkspaceSizesContext();
  const monthUsage = useLayoutMonthUsageContext();
  const { show } = useToastContext();
  return (
    <section>
      <h1 tabIndex={-1}>토스트 화면</h1>
      <p>단가 {prices?.get('small') ?? '모름'}</p>
      <p>사양 크기 {sizes?.get('small')?.size ?? '모름'}</p>
      <p>사용량 합계 {monthUsage?.total.amount ?? '모름'}</p>
      <button
        type="button"
        onClick={() =>
          show({
            key: 'lab1:stop',
            tone: 'error',
            title: 'lab1 중지에 실패했어요',
            detail: null,
            action: {
              label: '다시 시도',
              ariaLabel: 'lab1 중지 다시 시도',
              navigates: false,
              run: retryRun,
            },
          })
        }
      >
        토스트 띄우기
      </button>
    </section>
  );
}

const retryRun = vi.fn();

function renderLayout(path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<ConsoleLayoutPage />}>
          <Route path="/" element={<ListBody />} />
          <Route path="/toast" element={<ToastBody />} />
          <Route path="/quota" element={<QuotaBody />} />
          <Route path="/usage" element={<p>사용량 본문</p>} />
          <Route path="/workspaces/:name" element={<p>상세 본문</p>} />
        </Route>
        <Route path="/login" element={<p>로그인 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function flush(): Promise<void> {
  await act(async () => {});
}

function sidebar(): HTMLElement {
  return screen.getByRole('complementary', { name: '사이드바' });
}
function summary(): HTMLElement {
  return screen.getByRole('region', { name: '실행 현황' });
}

beforeEach(() => {
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
  meMock.mockResolvedValue({ id: 'u1', email: 'me@example.com' });
  // 기본은 쿼터 실패: 사이드바는 목록 기준 "Workspace N개"(029 SPEC).
  quotaMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
  listMock.mockResolvedValue([]);
  usageMock.mockResolvedValue({
    month: { year: 2026, month: 12 },
    total: { usageMs: 0, amount: '1234.50' },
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
  for (const mock of [listMock, sizesMock, usageMock, meMock, quotaMock]) {
    mock.mockReset();
  }
});

describe('구성', () => {
  it('상단바·사이드바·본문을 그리고, 본문은 레이아웃의 목록을 받는다', async () => {
    listMock.mockResolvedValue([ws('a', 'stopped'), ws('b', 'stopped')]);
    renderLayout();
    await flush();
    expect(screen.getByRole('banner')).toHaveTextContent('K8s Lab Console');
    expect(sidebar()).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('본문 2개');
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('상단바 제품 이름을 누르면 목록 화면으로 간다', async () => {
    renderLayout('/usage');
    await flush();
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('link', {
        name: 'K8s Lab Console',
      }),
    );
    await flush();
    expect(screen.getByRole('main')).toHaveTextContent('본문');
    expect(screen.getByRole('main')).not.toHaveTextContent('사용량 본문');
  });

  it('본문으로 건너뛰기 링크가 맨 앞에 있고 main을 가리킨다', async () => {
    renderLayout();
    await flush();
    await userEvent.tab();
    const skip = screen.getByRole('link', { name: '본문으로 건너뛰기' });
    expect(skip).toHaveFocus();
    const main = screen.getByRole('main');
    expect(skip).toHaveAttribute('href', `#${main.id}`);
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('건너뛰기 링크는 주소를 바꾸지 않고 초점만 main으로 옮긴다', async () => {
    renderLayout();
    await flush();
    const before = window.location.href;
    await userEvent.click(
      screen.getByRole('link', { name: '본문으로 건너뛰기' }),
    );
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.href).toBe(before);
  });

  it('상단바에 그 달 금액을 보인다', async () => {
    renderLayout();
    await flush();
    expect(screen.getByRole('banner')).toHaveTextContent(
      '12월 사용 1,234.50원',
    );
  });

  it('사용량 조회가 실패해도 본문은 그대로이고 금액 자리만 빈다', async () => {
    usageMock.mockReset();
    usageMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    renderLayout();
    await flush();
    expect(screen.getByRole('banner')).not.toHaveTextContent('사용');
    expect(screen.getByRole('main')).toHaveTextContent('본문 0개');
  });
});

describe('메뉴', () => {
  it('지금 화면에 aria-current를 붙이고, 누르면 옮기며 금액을 다시 부른다', async () => {
    renderLayout();
    await flush();
    const workspace = within(sidebar()).getByRole('link', {
      name: 'Workspace',
    });
    const usage = within(sidebar()).getByRole('link', { name: '사용량' });
    expect(workspace).toHaveAttribute('aria-current', 'page');

    await userEvent.click(usage);
    await flush();
    expect(screen.getByRole('main')).toHaveTextContent('사용량 본문');
    expect(usage).toHaveAttribute('aria-current', 'page');
    expect(workspace).not.toHaveAttribute('aria-current');
    expect(usageMock).toHaveBeenCalledTimes(2);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('쿼리가 있어도 사용량 메뉴가 지금 화면이다', async () => {
    renderLayout('/usage?month=2026-11');
    await flush();
    expect(
      within(sidebar()).getByRole('link', { name: '사용량' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('상세 화면에서는 Workspace 메뉴가 aria-current=true다', async () => {
    renderLayout('/workspaces/lab1');
    await flush();
    expect(screen.getByRole('main')).toHaveTextContent('상세 본문');
    expect(
      within(sidebar()).getByRole('link', { name: 'Workspace' }),
    ).toHaveAttribute('aria-current', 'true');
  });
});

describe('요약 패널', () => {
  it('실행 중인 것의 개수와 시간당 요금, 전체 개수를 보인다(중지 중 포함, 준비 중 제외)', async () => {
    listMock.mockResolvedValue([
      ws('a', 'running', 'small'),
      ws('b', 'running', 'medium'),
      ws('c', 'pending'),
    ]);
    renderLayout();
    await flush();
    expect(summary()).toHaveTextContent('실행 중 2개 · 시간당 300원');
    expect(summary()).toHaveTextContent('Workspace 3');
  });

  it('쿼터를 받으면 개수 줄이 "Workspace 사용량 / 한도"이고, 본문도 같은 쿼터를 받는다', async () => {
    quotaMock.mockReset();
    quotaMock.mockResolvedValue({
      workspaces: { used: 3, limit: 10 },
      cpuMillicores: { used: 0, limit: 2000 },
      memoryBytes: { used: 0, limit: 4 * 1024 ** 3 },
    });
    listMock.mockResolvedValue([ws('a', 'stopped')]);
    renderLayout('/quota');
    await flush();
    expect(summary()).toHaveTextContent('Workspace 3 / 10');
    expect(screen.getByText('본문 쿼터 3')).toBeInTheDocument();
  });

  it('크기 목록이 실패하면 요금 없이 개수만 보이고 본문은 동작한다', async () => {
    sizesMock.mockReset();
    sizesMock.mockRejectedValue(new AppError(ErrorCode.UNKNOWN_ERROR));
    listMock.mockResolvedValue([ws('a', 'running')]);
    renderLayout();
    await flush();
    expect(summary()).toHaveTextContent('실행 중 1개');
    expect(summary()).not.toHaveTextContent('시간당');
    expect(screen.getByRole('main')).toHaveTextContent('본문 1개');
  });

  it('처음 불러오기가 실패하면 다시 시도. 누르면 초점은 "실행 현황", 성공하면 값을 보인다', async () => {
    listMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue([ws('a', 'stopped')]);
    renderLayout();
    await flush();
    expect(summary()).toHaveTextContent('현황을 불러오지 못했어요');

    await userEvent.click(
      screen.getByRole('button', { name: '실행 현황 다시 시도' }),
    );
    expect(
      screen.getByRole('heading', { level: 2, name: '실행 현황' }),
    ).toHaveFocus();
    await flush();
    expect(summary()).toHaveTextContent('과금 중인 workspace 없음');
    expect(summary()).toHaveTextContent('Workspace 1');
  });
});

describe('계정', () => {
  async function openAccountMenu(): Promise<void> {
    await userEvent.click(screen.getByRole('button', { name: '계정 메뉴' }));
  }

  it('상단바 계정 메뉴: 이메일과 로그아웃. 로그아웃하면 토큰을 지운다. 사이드바에는 계정이 없다', async () => {
    renderLayout();
    await flush();
    expect(sidebar()).not.toHaveTextContent('me@example.com');
    expect(
      screen.getByRole('button', { name: '계정 메뉴' }),
    ).toHaveAccessibleDescription('me@example.com');
    await openAccountMenu();
    expect(screen.getByRole('banner')).toHaveTextContent('me@example.com');
    await userEvent.click(screen.getByRole('menuitem', { name: '로그아웃' }));
    expect(clearMock).toHaveBeenCalled();
  });

  it('계정 메뉴 "사용량 보기"는 /usage로 옮긴다', async () => {
    renderLayout();
    await flush();
    await openAccountMenu();
    await userEvent.click(
      screen.getByRole('menuitem', { name: '사용량 보기' }),
    );
    await flush();
    expect(screen.getByText('사용량 본문')).toBeInTheDocument();
  });

  it('내 정보가 실패하면 계정 메뉴에 "내 정보 다시 시도"를 보이고 고르면 다시 부른다', async () => {
    meMock.mockReset();
    meMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue({ id: 'u1', email: 'me@example.com' });
    renderLayout();
    await flush();
    await openAccountMenu();
    await userEvent.click(
      screen.getByRole('menuitem', { name: '내 정보 다시 시도' }),
    );
    await flush();
    expect(
      screen.getByRole('button', { name: '계정 메뉴' }),
    ).toHaveAccessibleDescription('me@example.com');
  });

  it('어느 요청이든 401이면 로그인 화면으로 간다', async () => {
    usageMock.mockReset();
    usageMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderLayout();
    await flush();
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });
});

describe('좁은 화면', () => {
  it('메뉴 버튼으로 펼치고 닫는다', async () => {
    setWideLayout(false);
    renderLayout();
    await flush();
    const button = screen.getByRole('button', { name: '메뉴' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', sidebar().id);
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(sidebar()).toHaveAttribute('data-open', 'true');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('사이드바 안에서 Esc를 누르면 닫고 초점을 메뉴 버튼으로 옮긴다', async () => {
    setWideLayout(false);
    renderLayout();
    await flush();
    const button = screen.getByRole('button', { name: '메뉴' });
    await userEvent.click(button);
    within(sidebar()).getByRole('link', { name: '사용량' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('메뉴로 이동하면 닫힌다', async () => {
    setWideLayout(false);
    renderLayout();
    await flush();
    const button = screen.getByRole('button', { name: '메뉴' });
    await userEvent.click(button);
    await userEvent.click(
      within(sidebar()).getByRole('link', { name: '사용량' }),
    );
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('제품 이름으로 이동해도 닫힌다(같은 목록 경로여도)', async () => {
    setWideLayout(false);
    renderLayout();
    await flush();
    const button = screen.getByRole('button', { name: '메뉴' });
    await userEvent.click(button);
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('link', {
        name: 'K8s Lab Console',
      }),
    );
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('넓어지면 닫힌다', async () => {
    setWideLayout(false);
    renderLayout();
    await flush();
    const button = screen.getByRole('button', { name: '메뉴' });
    await userEvent.click(button);
    setWideLayout(true);
    expect(sidebar()).toHaveAttribute('data-open', 'false');
  });
});

describe('토스트·단가', () => {
  it('본문은 레이아웃의 단가와 크기 목록, 이번 달 사용량을 받는다', async () => {
    renderLayout('/toast');
    await flush();
    expect(screen.getByRole('main')).toHaveTextContent('단가 100');
    expect(screen.getByRole('main')).toHaveTextContent('사양 크기 small');
    expect(screen.getByRole('main')).toHaveTextContent('사용량 합계 1234.50');
    // 상단바와 본문이 같은 응답 하나를 쓴다(요청 하나).
    expect(usageMock).toHaveBeenCalledTimes(1);
  });

  it('본문이 띄운 토스트가 영역에 보이고, 다시 시도는 제목에 초점을 준 뒤 run을 부른다', async () => {
    renderLayout('/toast');
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: '토스트 띄우기' }),
    );
    const region = screen.getByRole('region', { name: '알림' });
    expect(region).toHaveTextContent('lab1 중지에 실패했어요');
    await userEvent.click(
      within(region).getByRole('button', { name: 'lab1 중지 다시 시도' }),
    );
    expect(retryRun).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('heading', { level: 1, name: '토스트 화면' }),
    ).toHaveFocus();
    expect(
      screen.queryByRole('region', { name: '알림' }),
    ).not.toBeInTheDocument();
  });

  it('닫기는 제목에 초점을 주고 토스트를 지운다', async () => {
    renderLayout('/toast');
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: '토스트 띄우기' }),
    );
    await userEvent.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(
      screen.getByRole('heading', { level: 1, name: '토스트 화면' }),
    ).toHaveFocus();
    expect(
      screen.queryByRole('region', { name: '알림' }),
    ).not.toBeInTheDocument();
  });

  it('메뉴로 화면을 옮기면 토스트를 모두 지운다', async () => {
    renderLayout('/toast');
    await flush();
    await userEvent.click(
      screen.getByRole('button', { name: '토스트 띄우기' }),
    );
    await userEvent.click(
      within(sidebar()).getByRole('link', { name: '사용량' }),
    );
    await flush();
    expect(screen.getByRole('main')).toHaveTextContent('사용량 본문');
    expect(
      screen.queryByRole('region', { name: '알림' }),
    ).not.toBeInTheDocument();
  });
});

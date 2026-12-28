import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaceSizes } from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { QuotaContext } from '../hooks/useQuotaContext';
import { WorkspaceSizesContext } from '../hooks/useWorkspaceSizesContext';
import { PRICING_FAILED_TEXT, PRICING_NOT_READY_TEXT } from '../lib/pricing';
import { CAPACITY_FULL_TEXT } from '../lib/workspaceCapacity';
import type { QuotaState } from '../types/quota';
import type { WorkspaceSizeOption } from '../types/workspace';
import { PricingPage } from './PricingPage';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaceSizes: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaceSizes);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const GIB = 1024 ** 3;
const SIZES: WorkspaceSizeOption[] = [
  {
    size: 'small',
    cpuMillicores: 500,
    memoryBytes: GIB,
    storageBytes: 5 * GIB,
    pricePerHour: 100,
  },
  {
    size: 'medium',
    cpuMillicores: 1000,
    memoryBytes: 2 * GIB,
    storageBytes: 10 * GIB,
    pricePerHour: 1200,
  },
];
const SIZE_MAP: ReadonlyMap<string, WorkspaceSizeOption> = new Map(
  SIZES.map((option) => [option.size, option]),
);

function readyQuota(cpuUsed: number): QuotaState {
  return {
    status: 'ready',
    quota: {
      workspaces: { used: 1, limit: 10 },
      cpuMillicores: { used: cpuUsed, limit: 2000 },
      memoryBytes: { used: 0, limit: 4 * GIB },
    },
  };
}

function Tree({
  sizes,
  quota,
}: {
  sizes: ReadonlyMap<string, WorkspaceSizeOption> | null;
  quota: QuotaState;
}): ReactElement {
  return (
    <MemoryRouter initialEntries={['/pricing']}>
      <QuotaContext value={{ state: quota, retry: vi.fn() }}>
        <WorkspaceSizesContext value={sizes}>
          <Routes>
            <Route path="/pricing" element={<PricingPage />} />
            <Route path="/login" element={<p>로그인 화면</p>} />
            <Route path="/usage" element={<p>사용량 화면</p>} />
          </Routes>
        </WorkspaceSizesContext>
      </QuotaContext>
    </MemoryRouter>
  );
}

function renderPage({
  sizes = SIZE_MAP,
  quota = readyQuota(0),
}: {
  sizes?: ReadonlyMap<string, WorkspaceSizeOption> | null;
  quota?: QuotaState;
} = {}) {
  const result = render(<Tree sizes={sizes} quota={quota} />);
  return {
    rerender: (next: {
      sizes: ReadonlyMap<string, WorkspaceSizeOption> | null;
      quota?: QuotaState;
    }) =>
      result.rerender(<Tree sizes={next.sizes} quota={next.quota ?? quota} />),
  };
}

function rowTexts(): string[][] {
  const table = screen.getByRole('table', { name: '인스턴스 유형별 요금' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? ''),
    );
}

beforeEach(() => {
  readMock.mockReturnValue({ accessToken: 'token', expiresAt: 0 });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('인스턴스 유형별 요금 표', () => {
  it('레이아웃의 크기 목록이 있으면 요청 없이 API 순서대로 그린다', () => {
    renderPage();
    expect(
      screen.getByRole('heading', { level: 1, name: '요금' }),
    ).toBeVisible();
    expect(rowTexts()).toEqual([
      ['small', '0.5 vCPU', '1 GiB', '5 GiB', '100원', '4개'],
      ['medium', '1 vCPU', '2 GiB', '10 GiB', '1,200원', '2개'],
    ]);
    expect(listMock).not.toHaveBeenCalled();
  });

  it('열 머리 ⓘ를 누르면 "지금 더 실행"의 뜻을 보인다', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: '지금 더 실행 안내' }));
    expect(
      await screen.findByText(
        '지금 남은 동시 실행 한도로 이 유형을 몇 개 더 실행할 수 있는지예요.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['불러오는 중', { status: 'loading' } as QuotaState, null],
    ['준비 중', { status: 'notReady' } as QuotaState, PRICING_NOT_READY_TEXT],
    ['실패', { status: 'failed' } as QuotaState, PRICING_FAILED_TEXT],
  ])(
    '쿼터가 %s이면 "지금 더 실행" 칸은 —이고 표 아래 한 줄을 맞게 보인다',
    (_, quota, note) => {
      renderPage({ quota });
      expect(rowTexts().map((row) => row[5])).toEqual(['—', '—']);
      for (const text of [PRICING_NOT_READY_TEXT, PRICING_FAILED_TEXT]) {
        if (text === note) expect(screen.getByText(text)).toBeVisible();
        else expect(screen.queryByText(text)).not.toBeInTheDocument();
      }
    },
  );

  it('모든 크기가 0개이고 쓰는 것이 있으면 중지 안내 한 줄을 보인다', () => {
    renderPage({ quota: readyQuota(2000) });
    expect(rowTexts().map((row) => row[5])).toEqual(['0개', '0개']);
    expect(screen.getByText(CAPACITY_FULL_TEXT)).toBeVisible();
  });
});

describe('화면 상태', () => {
  it('레이아웃 값이 없으면 직접 불러오고, 그동안 "불러오는 중…"이다', async () => {
    listMock.mockResolvedValue({ items: SIZES, defaultSize: 'small' });
    renderPage({ sizes: null });
    expect(screen.getByText('불러오는 중…')).toBeVisible();
    expect(
      await screen.findByRole('table', { name: '인스턴스 유형별 요금' }),
    ).toBeVisible();
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(rowTexts().map((row) => row[0])).toEqual(['small', 'medium']);
  });

  it('실패하면 에러 문구와 다시 시도를 보이고, 다시 시도하면 제목으로 초점을 옮겨 다시 부른다', async () => {
    const user = userEvent.setup();
    let resolveRetry: (value: {
      items: WorkspaceSizeOption[];
      defaultSize: string;
    }) => void = () => {};
    listMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );
    renderPage({ sizes: null });
    expect(
      await screen.findByText(ErrorCode.NETWORK_ERROR.message),
    ).toBeVisible();
    // 과금 방식은 표 상태와 상관없이 보인다.
    expect(screen.getByRole('heading', { name: '과금 방식' })).toBeVisible();

    await user.click(
      screen.getByRole('button', { name: '인스턴스 유형별 요금 다시 시도' }),
    );
    expect(
      screen.getByRole('heading', { name: '인스턴스 유형별 요금' }),
    ).toHaveFocus();
    // 옛 실패를 남기지 않고 바로 불러오는 중이 된다.
    expect(screen.getByText('불러오는 중…')).toBeVisible();
    expect(
      screen.queryByText(ErrorCode.NETWORK_ERROR.message),
    ).not.toBeInTheDocument();

    await act(async () => resolveRetry({ items: SIZES, defaultSize: 'small' }));
    expect(
      screen.getByRole('table', { name: '인스턴스 유형별 요금' }),
    ).toBeVisible();
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('실패한 뒤 레이아웃이 크기 목록을 받으면 그것으로 표를 그린다', async () => {
    listMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { rerender } = renderPage({ sizes: null });
    expect(
      await screen.findByText(ErrorCode.NETWORK_ERROR.message),
    ).toBeVisible();
    rerender({ sizes: SIZE_MAP });
    expect(
      screen.getByRole('table', { name: '인스턴스 유형별 요금' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: '인스턴스 유형별 요금 다시 시도' }),
    ).not.toBeInTheDocument();
  });

  it('불러오는 중에 레이아웃 값이 오면 요청을 취소하고 그 값을 쓴다', async () => {
    let signal: AbortSignal | undefined;
    listMock.mockImplementation((request) => {
      signal = request.signal;
      return new Promise(() => {});
    });
    const { rerender } = renderPage({ sizes: null });
    await waitFor(() => expect(signal).toBeDefined());
    rerender({ sizes: SIZE_MAP });
    expect(signal?.aborted).toBe(true);
    expect(
      screen.getByRole('table', { name: '인스턴스 유형별 요금' }),
    ).toBeVisible();
  });

  it('401이면 토큰을 지우고 로그인 화면으로 보낸다', async () => {
    listMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderPage({ sizes: null });
    expect(await screen.findByText('로그인 화면')).toBeVisible();
    expect(clearMock).toHaveBeenCalled();
  });
});

describe('과금 방식', () => {
  it('네 줄을 보이고, 마지막 줄의 "사용량 보기"는 사용량 화면으로 간다', async () => {
    const user = userEvent.setup();
    renderPage();
    const rules = screen.getByRole('region', { name: '과금 방식' });
    expect(within(rules).getAllByRole('listitem')).toHaveLength(4);
    await user.click(within(rules).getByRole('link', { name: '사용량 보기' }));
    expect(screen.getByText('사용량 화면')).toBeVisible();
  });
});

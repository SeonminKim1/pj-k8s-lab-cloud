import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Quota, QuotaState } from '../types/quota';
import { QuotaOverview } from './QuotaOverview';

const GIB = 1024 ** 3;

const quota: Quota = {
  workspaces: { used: 9, limit: 10 },
  cpuMillicores: { used: 2500, limit: 2000 },
  memoryBytes: { used: 3 * GIB, limit: 4 * GIB },
};

function renderOverview(state: QuotaState, onRetry = vi.fn()) {
  render(<QuotaOverview state={state} onRetry={onRetry} />);
  return onRetry;
}

function region(): HTMLElement {
  return screen.getByRole('region', { name: '지금 실행 중인 자원' });
}

describe('QuotaOverview', () => {
  it('제목을 늘 보이고 보조 문장은 없다(044)', () => {
    renderOverview({ status: 'loading' });
    const heading = screen.getByRole('heading', {
      level: 2,
      name: '지금 실행 중인 자원',
    });
    // 머리에는 제목만 있다.
    expect(heading.parentElement).toHaveTextContent(/^지금 실행 중인 자원$/);
    expect(screen.queryByText(/달을 바꿔도 같아요/)).toBeNull();
  });

  it.each([
    [{ status: 'loading' } as const, '불러오는 중…'],
    [
      { status: 'notReady' } as const,
      '계정을 준비하고 있어요. 잠시 뒤 자동으로 보여요.',
    ],
    [{ status: 'failed' } as const, '쿼터를 불러오지 못했어요'],
  ])('%o 상태 문구', (state, text) => {
    renderOverview(state);
    expect(within(region()).getByText(text)).toBeInTheDocument();
    expect(within(region()).queryAllByRole('heading', { level: 3 })).toEqual(
      [],
    );
  });

  it('다시 시도는 실패일 때만 있다', () => {
    renderOverview({ status: 'notReady' });
    expect(
      screen.queryByRole('button', { name: '쿼터 다시 시도' }),
    ).not.toBeInTheDocument();
  });

  it('다시 시도는 초점을 영역 제목으로 옮기고 onRetry를 부른다', async () => {
    const onRetry = renderOverview({ status: 'failed' });
    await userEvent.click(
      screen.getByRole('button', { name: '쿼터 다시 시도' }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('heading', { level: 2, name: '지금 실행 중인 자원' }),
    ).toHaveFocus();
  });

  it('값이 있으면 카드 3장을 순서대로 그린다', () => {
    renderOverview({ status: 'ready', quota });
    const items = within(region()).getAllByRole('listitem');
    expect(items).toHaveLength(3);

    const [workspaces, cpu, memory] = items;
    expect(
      within(workspaces).getByRole('heading', { level: 3, name: 'Workspace' }),
    ).toBeInTheDocument();
    expect(workspaces).toHaveTextContent('9 / 10개');
    expect(workspaces).toHaveTextContent('1개 더 만들 수 있어요');

    expect(
      within(cpu).getByRole('heading', { level: 3, name: '동시 실행 CPU' }),
    ).toBeInTheDocument();
    expect(cpu).toHaveTextContent('2.5 / 2 vCPU');
    expect(cpu).toHaveTextContent(
      '한도에 닿았어요. 실행 중인 workspace를 중지해야 새로 켤 수 있어요',
    );

    expect(
      within(memory).getByRole('heading', {
        level: 3,
        name: '동시 실행 메모리',
      }),
    ).toBeInTheDocument();
    expect(memory).toHaveTextContent('3 / 4 GiB');
    expect(memory).toHaveTextContent('1 GiB 남음');
  });

  it('머리 한 줄에 제목과 남은 양을 두고 그 아래 숫자(053)', () => {
    renderOverview({ status: 'ready', quota });
    const [, , memory] = within(region()).getAllByRole('listitem');
    expect(memory!.textContent).toBe('동시 실행 메모리1 GiB 남음3 / 4 GiB');
  });

  it('조회마다 읽어 주지 않는다(status 영역 아님)', () => {
    renderOverview({ status: 'ready', quota });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { STATUS_FILTER_VALUES } from '../lib/workspaceTable';
import type { WorkspaceStatusFilter } from '../types/workspace';
import { WorkspaceFilterBar } from './WorkspaceFilterBar';

function renderBar(
  patch: Partial<{
    query: string;
    status: WorkspaceStatusFilter;
    showCount: boolean;
  }> = {},
) {
  const onQueryChange = vi.fn();
  const onStatusChange = vi.fn();
  const searchInputRef = createRef<HTMLInputElement>();
  render(
    <WorkspaceFilterBar
      query={patch.query ?? ''}
      status={patch.status ?? 'all'}
      onQueryChange={onQueryChange}
      onStatusChange={onStatusChange}
      total={5}
      shown={2}
      showCount={patch.showCount ?? false}
      searchInputRef={searchInputRef}
    />,
  );
  return { onQueryChange, onStatusChange, searchInputRef };
}

describe('WorkspaceFilterBar', () => {
  it('검색칸과 상태 필터를 라벨로 찾는다', () => {
    const { searchInputRef } = renderBar({ query: 'lab', status: 'failed' });
    const search = screen.getByRole('searchbox', { name: '이름으로 검색' });
    expect(search).toHaveValue('lab');
    expect(search).toHaveAttribute('maxLength', '200');
    expect(searchInputRef.current).toBe(search);
    expect(screen.getByRole('combobox', { name: '상태' })).toHaveValue(
      'failed',
    );
  });

  it('선택지는 SPEC 순서다', () => {
    renderBar();
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['전체', '실행 중', '준비 중', '중지', '실패', '삭제 중']);
    expect(
      screen
        .getAllByRole('option')
        .map((option) => option.getAttribute('value')),
    ).toEqual(['all', ...STATUS_FILTER_VALUES]);
  });

  it('입력하면 값을 그대로 올린다', async () => {
    const { onQueryChange } = renderBar();
    await userEvent.type(screen.getByRole('searchbox'), 'a');
    expect(onQueryChange).toHaveBeenCalledWith('a');
  });

  it('필터를 고르면 값을 올린다', async () => {
    const { onStatusChange } = renderBar();
    await userEvent.selectOptions(screen.getByRole('combobox'), '삭제 중');
    expect(onStatusChange).toHaveBeenCalledWith('deleting');
  });

  it('다른 필터에서 "전체"로 되돌린다', async () => {
    const { onStatusChange } = renderBar({ status: 'running' });
    await userEvent.selectOptions(screen.getByRole('combobox'), '전체');
    expect(onStatusChange).toHaveBeenCalledWith('all');
  });

  it('개수는 showCount일 때만 보이고 live region이 아니다', () => {
    renderBar({ showCount: true });
    const count = screen.getByText('5개 중 2개');
    expect(count.closest('[role="status"],[aria-live]')).toBeNull();
  });

  it('showCount가 아니면 개수를 숨긴다', () => {
    renderBar();
    expect(screen.queryByText(/개 중/)).not.toBeInTheDocument();
  });
});

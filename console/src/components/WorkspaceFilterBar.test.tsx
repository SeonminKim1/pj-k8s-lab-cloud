import { render, screen, within } from '@testing-library/react';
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
    size: string | null;
    sizeOptions: readonly string[];
    showCount: boolean;
  }> = {},
) {
  const onQueryChange = vi.fn();
  const onStatusChange = vi.fn();
  const onSizeChange = vi.fn();
  const onClear = vi.fn();
  const searchInputRef = createRef<HTMLInputElement>();
  render(
    <WorkspaceFilterBar
      query={patch.query ?? ''}
      status={patch.status ?? 'all'}
      onQueryChange={onQueryChange}
      onStatusChange={onStatusChange}
      size={patch.size ?? null}
      sizeOptions={patch.sizeOptions ?? ['small', 'medium']}
      onSizeChange={onSizeChange}
      total={5}
      shown={2}
      showCount={patch.showCount ?? false}
      onClear={onClear}
      searchInputRef={searchInputRef}
    />,
  );
  return {
    onQueryChange,
    onStatusChange,
    onSizeChange,
    onClear,
    searchInputRef,
  };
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
    const status = screen.getByRole('combobox', { name: '상태' });
    expect(
      within(status)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['전체', '실행 중', '준비 중', '중지', '실패', '삭제 중']);
    expect(
      within(status)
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
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: '상태' }),
      '삭제 중',
    );
    expect(onStatusChange).toHaveBeenCalledWith('deleting');
  });

  it('다른 필터에서 "전체"로 되돌린다', async () => {
    const { onStatusChange } = renderBar({ status: 'running' });
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: '상태' }),
      '전체',
    );
    expect(onStatusChange).toHaveBeenCalledWith('all');
  });

  it('개수는 showCount일 때만 보이고 live region이 아니다', () => {
    renderBar({ showCount: true });
    const count = screen.getByText('5개 중 2개');
    expect(count.closest('[role="status"],[aria-live]')).toBeNull();
  });

  it('showCount가 아니면 개수와 조건 지우기를 숨긴다', () => {
    renderBar();
    expect(screen.queryByText(/개 중/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '조건 지우기' }),
    ).not.toBeInTheDocument();
  });

  it('조건이 걸리면 개수 옆 조건 지우기를 누를 수 있다', async () => {
    const { onClear } = renderBar({ showCount: true });
    await userEvent.click(screen.getByRole('button', { name: '조건 지우기' }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('크기 필터: 모든 크기 뒤에 받은 선택지 순서, 고른 값을 보인다', () => {
    renderBar({ size: 'medium', sizeOptions: ['small', 'medium', 'old'] });
    const size = screen.getByRole('combobox', { name: '인스턴스 유형' });
    expect(size).toHaveValue('medium');
    expect(
      within(size)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['모든 인스턴스 유형', 'small', 'medium', 'old']);
  });

  it('크기를 고르면 이름을, 모든 크기면 null을 올린다', async () => {
    const { onSizeChange } = renderBar({ size: 'small' });
    const size = screen.getByRole('combobox', { name: '인스턴스 유형' });
    await userEvent.selectOptions(size, 'medium');
    expect(onSizeChange).toHaveBeenLastCalledWith('medium');
    await userEvent.selectOptions(size, '모든 인스턴스 유형');
    expect(onSizeChange).toHaveBeenLastCalledWith(null);
  });
});

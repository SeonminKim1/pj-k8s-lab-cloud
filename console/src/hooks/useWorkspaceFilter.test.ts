import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createNavigationHarness } from '../test/navigationHarness';
import { useWorkspaceFilter } from './useWorkspaceFilter';

function renderFilter(path = '/') {
  const harness = createNavigationHarness(path);
  const view = renderHook(() => useWorkspaceFilter(), {
    wrapper: harness.wrapper,
  });
  return { ...view, location: harness.location, go: harness.go };
}

describe('useWorkspaceFilter', () => {
  it('쿼리가 없으면 빈 검색과 전체', () => {
    const { result } = renderFilter();
    expect(result.current.filter).toEqual({
      query: '',
      status: 'all',
      size: null,
    });
  });

  it('URL의 q·status를 읽는다(반복되면 마지막 값)', () => {
    const { result } = renderFilter('/?q=a&q=Lab&status=running&status=failed');
    expect(result.current.filter).toEqual({
      query: 'Lab',
      status: 'failed',
      size: null,
    });
  });

  it('q는 200자에서 자른다', () => {
    const { result } = renderFilter(`/?q=${'a'.repeat(250)}`);
    expect(result.current.filter.query).toHaveLength(200);
  });

  it('모르는 status는 전체로 보고 URL에서 status만 지운다(replace)', () => {
    const { result, location } = renderFilter('/?q=lab&status=bogus');
    expect(result.current.filter).toEqual({
      query: 'lab',
      status: 'all',
      size: null,
    });
    expect(location().path).toBe('/?q=lab');
  });

  it('검색어를 바꾸면 q를 쓰고, 빈 검색이면 q를 뺀다', () => {
    const { result, location } = renderFilter('/?status=failed');
    act(() => result.current.setQuery('lab '));
    expect(location().path).toBe('/?status=failed&q=lab+');
    expect(result.current.filter.query).toBe('lab ');
    act(() => result.current.setQuery(''));
    expect(location().path).toBe('/?status=failed');
  });

  it('이 hook이 쓴 URL에는 표시를 달고, 표시 없는 URL 변경(링크 등)만 검색어에 옮긴다', () => {
    const { result, location, go } = renderFilter('/?q=old');
    act(() => result.current.setQuery('new'));
    expect(location().state).toEqual({ workspaceFilter: true });
    expect(result.current.filter.query).toBe('new');
    act(() => go('/?q=linked'));
    expect(result.current.filter.query).toBe('linked');
  });

  it('필터를 바꾸면 status를 쓰고, 전체면 뺀다', () => {
    const { result, location } = renderFilter();
    act(() => result.current.setStatus('pending'));
    expect(location().path).toBe('/?status=pending');
    expect(result.current.filter.status).toBe('pending');
    act(() => result.current.setStatus('all'));
    expect(location().path).toBe('/');
  });

  it('clear는 두 조건을 모두 뺀다(다른 쿼리는 둔다)', () => {
    const { result, location } = renderFilter('/?q=lab&status=failed&x=1');
    act(() => result.current.clear());
    expect(location().path).toBe('/?x=1');
    expect(result.current.filter).toEqual({
      query: '',
      status: 'all',
      size: null,
    });
  });

  it('쓰기는 방문 기록을 늘리지 않는다(replace): 뒤로 가면 목록 전 화면', () => {
    const harness = createNavigationHarness('/usage');
    const view = renderHook(() => useWorkspaceFilter(), {
      wrapper: harness.wrapper,
    });
    harness.go('/');
    act(() => view.result.current.setQuery('a'));
    act(() => view.result.current.setQuery('ab'));
    act(() => view.result.current.setStatus('failed'));
    expect(harness.location().path).toBe('/?q=ab&status=failed');
    harness.go(-1);
    expect(harness.location().path).toBe('/usage');
  });
});

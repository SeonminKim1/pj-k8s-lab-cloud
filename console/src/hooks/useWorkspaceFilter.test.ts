import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createNavigationHarness } from '../test/navigationHarness';
import { useWorkspaceFilter } from './useWorkspaceFilter';

function renderFilter(
  path = '/',
  validSizes: ReadonlySet<string> | null = null,
) {
  const harness = createNavigationHarness(path);
  const view = renderHook(
    (props: { validSizes: ReadonlySet<string> | null }) =>
      useWorkspaceFilter(props),
    { wrapper: harness.wrapper, initialProps: { validSizes } },
  );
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

  it('clear는 검색·상태를 뺀다(다른 쿼리는 둔다)', () => {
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
    const view = renderHook(() => useWorkspaceFilter({ validSizes: null }), {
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

  describe('정렬(040)', () => {
    it('쿼리가 없으면 만든 시각 최신순', () => {
      const { result } = renderFilter();
      expect(result.current.sort).toEqual({
        column: 'created',
        direction: 'desc',
      });
    });

    it('URL sort를 읽는다(반복되면 마지막 값)', () => {
      const { result } = renderFilter('/?sort=name&sort=-status');
      expect(result.current.sort).toEqual({
        column: 'status',
        direction: 'desc',
      });
    });

    // `price`는 042 전의 요금 열, `usage`는 052 전의 "{M}월 사용" 열이다(옛 링크).
    it.each([
      'sort=bogus',
      'sort=',
      'sort=-created',
      'sort=-price',
      'sort=usage',
      'sort=-usage',
    ])('%s는 기본으로 보고 sort만 지운다', (query) => {
      const { result, location } = renderFilter(`/?q=lab&${query}`);
      expect(result.current.sort.column).toBe('created');
      expect(location().path).toBe('/?q=lab');
    });

    it('머리를 누르면 바로 바뀌고 URL에 replace로 쓴다. 기본으로 돌아가면 뺀다', () => {
      const { result, location } = renderFilter('/?q=lab');
      act(() => result.current.toggleSort('created'));
      expect(result.current.sort).toEqual({
        column: 'created',
        direction: 'asc',
      });
      expect(location().path).toBe('/?q=lab&sort=created');
      expect(location().state).toEqual({ workspaceFilter: true });
      act(() => result.current.toggleSort('created'));
      expect(location().path).toBe('/?q=lab');
      act(() => result.current.toggleSort('name'));
      expect(location().path).toBe('/?q=lab&sort=name');
    });

    it('링크로 들어온 정렬은 화면 값에 옮긴다', () => {
      const { result, go } = renderFilter('/');
      act(() => go('/?sort=status'));
      expect(result.current.sort).toEqual({
        column: 'status',
        direction: 'asc',
      });
    });

    it('clear는 정렬을 남긴다', () => {
      const { result, location } = renderFilter(
        '/?q=lab&status=failed&size=small&sort=name',
        new Set(['small']),
      );
      act(() => result.current.clear());
      expect(location().path).toBe('/?sort=name');
      expect(result.current.filter).toEqual({
        query: '',
        status: 'all',
        size: null,
      });
      expect(result.current.sort.column).toBe('name');
    });
  });

  describe('크기(040)', () => {
    it('URL size를 읽는다', () => {
      const { result } = renderFilter('/?size=small');
      expect(result.current.filter.size).toBe('small');
    });

    it.each([
      ['빈 값', ''],
      ['64자', 'a'.repeat(64)],
    ])('%s은 목록을 기다리지 않고 바로 지운다', (_title, value) => {
      const { result, location } = renderFilter(`/?q=lab&size=${value}`);
      expect(result.current.filter.size).toBeNull();
      expect(location().path).toBe('/?q=lab');
    });

    it('고르면 size를 쓰고, 모든 크기면 뺀다', () => {
      const { result, location } = renderFilter('/');
      act(() => result.current.setSize('medium'));
      expect(result.current.filter.size).toBe('medium');
      expect(location().path).toBe('/?size=medium');
      act(() => result.current.setSize(null));
      expect(location().path).toBe('/');
    });

    it('판정할 크기를 모르는 동안(null)은 틀린 값도 그대로 둔다', () => {
      const { result, location } = renderFilter('/?size=gone');
      expect(result.current.filter.size).toBe('gone');
      expect(location().path).toBe('/?size=gone');
    });

    it('크기를 알게 되면 틀린 값을 한 번 판정해 URL과 화면 값에서 지운다', () => {
      const { result, location, rerender } = renderFilter('/?q=a&size=gone');
      rerender({ validSizes: new Set(['small']) });
      expect(result.current.filter.size).toBeNull();
      expect(location().path).toBe('/?q=a');
    });

    it('맞는 값은 판정 뒤 크기 목록에서 사라져도 다시 보지 않는다', () => {
      const { result, location, rerender } = renderFilter(
        '/?size=old',
        new Set(['small', 'old']),
      );
      expect(result.current.filter.size).toBe('old');
      // 폴링으로 그 크기의 마지막 행이 지워졌다.
      rerender({ validSizes: new Set(['small']) });
      expect(result.current.filter.size).toBe('old');
      expect(location().path).toBe('/?size=old');
    });

    it('필터에서 고른 값은 판정하지 않는다', () => {
      const { result, location, rerender } = renderFilter(
        '/',
        new Set(['small']),
      );
      act(() => result.current.setSize('medium'));
      rerender({ validSizes: new Set(['small']) });
      expect(result.current.filter.size).toBe('medium');
      expect(location().path).toBe('/?size=medium');
    });

    it('링크로 새 값이 들어오면 그 값은 다시 판정한다', () => {
      const valid = new Set(['small']);
      const { result, location, go } = renderFilter('/?size=small', valid);
      act(() => go('/?size=nope'));
      expect(result.current.filter.size).toBeNull();
      expect(location().path).toBe('/');
    });

    it('지운 틀린 값이 같은 화면에서 링크로 다시 들어와도 지운다', () => {
      const valid = new Set(['small']);
      const { result, location, go } = renderFilter('/?size=bogus', valid);
      expect(location().path).toBe('/');
      act(() => go('/?size=bogus'));
      expect(result.current.filter.size).toBeNull();
      expect(location().path).toBe('/');
    });
  });
});

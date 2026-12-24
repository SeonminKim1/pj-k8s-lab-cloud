import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  nextSort,
  parseSizeParam,
  parseSortParam,
  parseStatusFilter,
  QUERY_MAX_LENGTH,
  sortParamOf,
  type WorkspaceFilter,
} from '../lib/workspaceTable';
import type {
  WorkspaceSort,
  WorkspaceSortColumn,
  WorkspaceStatusFilter,
} from '../types/workspace';

/** `useWorkspaceFilter`의 입력. */
export type WorkspaceFilterInput = {
  /**
   * URL `size`가 맞는지 판정할 크기 이름(크기 목록 API ∪ 목록 항목의 크기). 둘 중 하나라도 아직이면(받기 전,
   * 크기 목록 실패) null이고, 그동안은 판정하지 않는다.
   */
  validSizes: ReadonlySet<string> | null;
};

/** 목록 화면의 검색·필터·정렬 조건과 바꾸는 함수. */
export type WorkspaceFilterHandle = {
  filter: WorkspaceFilter;
  sort: WorkspaceSort;
  setQuery: (query: string) => void;
  setStatus: (status: WorkspaceStatusFilter) => void;
  /** 크기를 고른다(null = 모든 크기). */
  setSize: (size: string | null) => void;
  /** 열 머리를 눌렀을 때(040 SPEC "누르기"). */
  toggleSort: (column: WorkspaceSortColumn) => void;
  /** 검색·상태·크기를 기본값으로. 정렬은 그대로 둔다. */
  clear: () => void;
};

/** 화면 값(draft). 정렬도 같은 흐름으로 그린다(PLAN "결정"). */
type Conditions = { filter: WorkspaceFilter; sort: WorkspaceSort };

const DEFAULT_FILTER: WorkspaceFilter = {
  query: '',
  status: 'all',
  size: null,
};

/** 이 hook이 쓴 URL 변경 표시(location.state). */
const OWN_WRITE_STATE = { workspaceFilter: true } as const;

function isOwnWrite(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'workspaceFilter' in state &&
    state.workspaceFilter === true
  );
}

/** URL 쓰기 한 번에 바꿀 값. `undefined`는 그대로 둔다. */
type ConditionPatch = {
  q?: string;
  status?: WorkspaceStatusFilter;
  size?: string | null;
  sort?: WorkspaceSort;
};

function applyPatch(
  prev: URLSearchParams,
  patch: ConditionPatch,
): URLSearchParams {
  const next = new URLSearchParams(prev);
  if (patch.q !== undefined) {
    const q = patch.q.slice(0, QUERY_MAX_LENGTH);
    if (q === '') next.delete('q');
    else next.set('q', q);
  }
  if (patch.status !== undefined) {
    if (patch.status === 'all') next.delete('status');
    else next.set('status', patch.status);
  }
  if (patch.size !== undefined) {
    if (patch.size === null) next.delete('size');
    else next.set('size', patch.size);
  }
  if (patch.sort !== undefined) {
    const sort = sortParamOf(patch.sort);
    if (sort === null) next.delete('sort');
    else next.set('sort', sort);
  }
  return next;
}

function sameConditions(a: Conditions, b: Conditions): boolean {
  return (
    a.filter.query === b.filter.query &&
    a.filter.status === b.filter.status &&
    a.filter.size === b.filter.size &&
    sortParamOf(a.sort) === sortParamOf(b.sort)
  );
}

/**
 * 검색·필터·정렬 조건(026·040 SPEC). URL `q`·`status`·`size`·`sort`에 두고, 쓰기는 `replace`(글자마다 방문 기록이
 * 쌓이지 않게)이고 기본값은 쿼리에서 뺀다. 반복된 값은 마지막 것을 쓰고, `q`는 200자에서 자른다.
 * - 모르는 `status`·`sort`, `sort=-created`, 빈 `size`·64자 이상 `size`는 그 쿼리만 바로 지운다
 * - URL에서 들어온 `size`는 `validSizes`가 생긴 뒤 판정해 틀리면 지운다(화면 값도 모든 크기로). 이 hook이 쓴 값과
 *   맞다고 판정한 값은 다시 보지 않는다(폴링으로 행이 사라져도 조건이 말없이 풀리지 않게)
 */
export function useWorkspaceFilter({
  validSizes,
}: WorkspaceFilterInput): WorkspaceFilterHandle {
  const [searchParams, setSearchParams] = useSearchParams();
  const last = (key: string): string | null =>
    searchParams.getAll(key).at(-1) ?? null;
  // 200자를 넘는 `q`는 읽을 때만 자른다. URL은 다음 입력 때 잘린 값으로 바뀐다(SPEC은 `status`만 지운다).
  const urlQuery = (last('q') ?? '').slice(0, QUERY_MAX_LENGTH);
  const parsedStatus = parseStatusFilter(last('status'));
  const parsedSize = parseSizeParam(last('size'));
  const sortRaw = last('sort');
  const parsedSort = parseSortParam(sortRaw);
  const clearStatus = parsedStatus === null;
  const clearSize = parsedSize.shouldClear;
  const clearSort = parsedSort.shouldClear;

  useEffect(() => {
    if (!clearStatus && !clearSize && !clearSort) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (clearStatus) next.delete('status');
        if (clearSize) next.delete('size');
        if (clearSort) next.delete('sort');
        return next;
      },
      { replace: true, state: OWN_WRITE_STATE },
    );
  }, [clearStatus, clearSize, clearSort, setSearchParams]);

  const update = useCallback(
    (patch: ConditionPatch) => {
      setSearchParams((prev) => applyPatch(prev, patch), {
        replace: true,
        state: OWN_WRITE_STATE,
      });
    },
    [setSearchParams],
  );

  // 조건은 지역 값(draft)으로 바로 그린다. BrowserRouter는 위치 변경을 transition으로 반영해 URL 값이
  // 늦게 오는데, 제어 입력을 늦은 값으로 그리면 글자가 되돌아가거나 한글 조합이 깨지고 select·정렬 화살표가
  // 잠깐 옛 값으로 돌아간다. 이 hook이 쓴 URL 변경에는 state 표시를 달고, 표시가 없는 변경(처음 진입, 링크,
  // 뒤로 가기)만 draft에 옮긴다.
  const urlSize = parsedSize.value;
  const urlStatus = parsedStatus ?? 'all';
  const urlConditions = useMemo<Conditions>(
    () => ({
      filter: { query: urlQuery, status: urlStatus, size: urlSize },
      sort: parseSortParam(sortRaw).value,
    }),
    [urlQuery, urlStatus, urlSize, sortRaw],
  );
  const [draft, setDraft] = useState(urlConditions);
  const ownWrite = isOwnWrite(useLocation().state);
  // URL 값이 바뀐 렌더에서 맞춘다(effect로 하면 옛 draft로 한 번 더 그린다).
  const [seen, setSeen] = useState(urlConditions);
  if (seen !== urlConditions) {
    setSeen(urlConditions);
    if (!sameConditions(seen, urlConditions) && !ownWrite) {
      setDraft(urlConditions);
    }
  }

  // 맞다고 판정했거나 이 hook이 쓴 크기 값. 이 값은 다시 판정하지 않는다(그 크기의 마지막 행이 폴링으로 지워져도
  // 조건이 말없이 풀리지 않게). 틀린 값은 지운 뒤 링크로 다시 들어오면 다시 판정한다.
  // 판정은 렌더 중에 하고(effect에서 화면 값을 바꾸면 틀린 조건으로 한 번 더 그린다), URL 지우기만 effect로 한다.
  const [passedSizes, setPassedSizes] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // 틀려서 URL에서 지우는 중인 값. URL에서 빠지면 비운다.
  const [invalidSize, setInvalidSize] = useState<string | null>(null);
  if (invalidSize !== null && urlSize !== invalidSize) {
    setInvalidSize(null);
  } else if (
    urlSize !== null &&
    validSizes !== null &&
    urlSize !== invalidSize &&
    !passedSizes.has(urlSize)
  ) {
    if (validSizes.has(urlSize)) {
      setPassedSizes(new Set(passedSizes).add(urlSize));
    } else {
      setInvalidSize(urlSize);
      // 화면 값은 이 hook이 쓴 URL 변경을 옮겨 받지 않으므로 함께 되돌린다.
      setDraft((current) =>
        current.filter.size === urlSize
          ? { ...current, filter: { ...current.filter, size: null } }
          : current,
      );
    }
  }
  useEffect(() => {
    if (invalidSize === null) return;
    setSearchParams(
      (prev) => {
        // 그사이 다른 값을 골랐으면 그대로 둔다.
        if (prev.getAll('size').at(-1) !== invalidSize) return prev;
        const next = new URLSearchParams(prev);
        next.delete('size');
        return next;
      },
      { replace: true, state: OWN_WRITE_STATE },
    );
  }, [invalidSize, setSearchParams]);

  const setFilter = useCallback((patch: Partial<WorkspaceFilter>) => {
    setDraft((current) => ({
      ...current,
      filter: { ...current.filter, ...patch },
    }));
  }, []);

  const setQuery = useCallback(
    (q: string) => {
      const query = q.slice(0, QUERY_MAX_LENGTH);
      setFilter({ query });
      update({ q: query });
    },
    [setFilter, update],
  );
  const setStatus = useCallback(
    (status: WorkspaceStatusFilter) => {
      setFilter({ status });
      update({ status });
    },
    [setFilter, update],
  );
  const setSize = useCallback(
    (size: string | null) => {
      // 선택지에서 고른 값은 판정하지 않는다(SPEC "크기 값 검증").
      if (size !== null) {
        setPassedSizes((current) =>
          current.has(size) ? current : new Set(current).add(size),
        );
      }
      setFilter({ size });
      update({ size });
    },
    [setFilter, update],
  );
  const currentSort = draft.sort;
  const toggleSort = useCallback(
    (column: WorkspaceSortColumn) => {
      const sort = nextSort(currentSort, column);
      setDraft((current) => ({ ...current, sort }));
      update({ sort });
    },
    [currentSort, update],
  );
  const clear = useCallback(() => {
    setDraft((current) => ({ ...current, filter: DEFAULT_FILTER }));
    update({ q: '', status: 'all', size: null });
  }, [update]);

  return {
    filter: draft.filter,
    sort: draft.sort,
    setQuery,
    setStatus,
    setSize,
    toggleSort,
    clear,
  };
}

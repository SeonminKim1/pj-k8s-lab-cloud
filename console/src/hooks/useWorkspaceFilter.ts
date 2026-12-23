import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import {
  parseStatusFilter,
  QUERY_MAX_LENGTH,
  type WorkspaceFilter,
} from '../lib/workspaceTable';
import type { WorkspaceStatusFilter } from '../types/workspace';

/** 목록 화면의 검색·필터 조건과 바꾸는 함수. */
export type WorkspaceFilterHandle = {
  filter: WorkspaceFilter;
  setQuery: (query: string) => void;
  setStatus: (status: WorkspaceStatusFilter) => void;
  /** 검색과 필터를 기본값(빈 검색, 전체)으로. */
  clear: () => void;
};

/**
 * 검색·필터 조건(SPEC "검색·필터"). URL `q`·`status`가 원본이고 따로 state를 두지 않는다(PLAN "조건은 URL이
 * 원본이다"). 쓰기는 `replace`(글자마다 방문 기록이 쌓이지 않게)이고 기본값은 쿼리에서 뺀다. 반복된 값은 마지막
 * 것을 쓰고, `q`는 200자에서 자른다. 모르는 `status`는 전체로 보고 URL에서 `status`만 지운다.
 */
export function useWorkspaceFilter(): WorkspaceFilterHandle {
  const [searchParams, setSearchParams] = useSearchParams();
  // 200자를 넘는 `q`는 읽을 때만 자른다. URL은 다음 입력 때 잘린 값으로 바뀐다(SPEC은 `status`만 지운다).
  const query = (searchParams.getAll('q').at(-1) ?? '').slice(
    0,
    QUERY_MAX_LENGTH,
  );
  const parsedStatus = parseStatusFilter(
    searchParams.getAll('status').at(-1) ?? null,
  );
  const shouldClearStatus = parsedStatus === null;

  useEffect(() => {
    if (!shouldClearStatus) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('status');
        return next;
      },
      { replace: true },
    );
  }, [shouldClearStatus, setSearchParams]);

  const update = useCallback(
    (patch: { q?: string; status?: WorkspaceStatusFilter }) => {
      setSearchParams(
        (prev) => {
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
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setQuery = useCallback((q: string) => update({ q }), [update]);
  const setStatus = useCallback(
    (status: WorkspaceStatusFilter) => update({ status }),
    [update],
  );
  const clear = useCallback(() => update({ q: '', status: 'all' }), [update]);

  const status = parsedStatus ?? 'all';
  // 값이 같으면 같은 객체(거른 행 계산을 폴링마다만 다시 하게).
  const filter = useMemo(() => ({ query, status }), [query, status]);
  return {
    filter,
    setQuery,
    setStatus,
    clear,
  };
}

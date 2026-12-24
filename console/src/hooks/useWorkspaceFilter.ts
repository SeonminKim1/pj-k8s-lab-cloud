import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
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

/**
 * 검색·필터 조건(SPEC "검색·필터"). URL `q`·`status`가 원본이고 따로 state를 두지 않는다(PLAN "조건은 URL이
 * 원본이다"). 쓰기는 `replace`(글자마다 방문 기록이 쌓이지 않게)이고 기본값은 쿼리에서 뺀다. 반복된 값은 마지막
 * 것을 쓰고, `q`는 200자에서 자른다. 모르는 `status`는 전체로 보고 URL에서 `status`만 지운다.
 */
export function useWorkspaceFilter(): WorkspaceFilterHandle {
  const [searchParams, setSearchParams] = useSearchParams();
  // 200자를 넘는 `q`는 읽을 때만 자른다. URL은 다음 입력 때 잘린 값으로 바뀐다(SPEC은 `status`만 지운다).
  const urlQuery = (searchParams.getAll('q').at(-1) ?? '').slice(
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
      { replace: true, state: OWN_WRITE_STATE },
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
        { replace: true, state: OWN_WRITE_STATE },
      );
    },
    [setSearchParams],
  );

  // 조건은 지역 값(draft)으로 바로 그린다. BrowserRouter는 위치 변경을 transition으로 반영해 URL 값이
  // 늦게 오는데, 제어 입력을 늦은 값으로 그리면 글자가 되돌아가거나 한글 조합이 깨지고 select가 잠깐
  // 옛 값으로 돌아간다. 이 hook이 쓴 URL 변경에는 state 표시를 달고, 표시가 없는 변경(처음 진입, 링크)만
  // draft에 옮긴다.
  const urlFilter = useMemo<WorkspaceFilter>(
    () => ({ query: urlQuery, status: parsedStatus ?? 'all', size: null }),
    [urlQuery, parsedStatus],
  );
  const [draft, setDraft] = useState(urlFilter);
  const ownWrite = isOwnWrite(useLocation().state);
  // URL 값이 바뀐 렌더에서 맞춘다(effect로 하면 옛 draft로 한 번 더 그린다).
  const [seen, setSeen] = useState(urlFilter);
  if (seen !== urlFilter) {
    setSeen(urlFilter);
    const changed =
      seen.query !== urlFilter.query || seen.status !== urlFilter.status;
    if (changed && !ownWrite) setDraft(urlFilter);
  }

  const setQuery = useCallback(
    (q: string) => {
      const query = q.slice(0, QUERY_MAX_LENGTH);
      setDraft((current) => ({ ...current, query }));
      update({ q: query });
    },
    [update],
  );
  const setStatus = useCallback(
    (status: WorkspaceStatusFilter) => {
      setDraft((current) => ({ ...current, status }));
      update({ status });
    },
    [update],
  );
  const clear = useCallback(() => {
    setDraft({ query: '', status: 'all', size: null });
    update({ q: '', status: 'all' });
  }, [update]);

  const filter = draft;
  return {
    filter,
    setQuery,
    setStatus,
    clear,
  };
}

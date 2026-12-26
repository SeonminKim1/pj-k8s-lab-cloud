import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { WorkspaceTableRow } from '../types/workspace';
import { createdAtViewOf } from '../lib/dateFormat';
import { selectMonthUsage } from '../lib/monthUsageSelection';
import { formatMonthUsageLabel } from '../lib/usageFormat';
import { currentKoreaMonth } from '../lib/usageMonth';
import {
  capacityGuideView,
  type CapacityGuideView,
} from '../lib/workspaceCapacity';
import { summarizeWorkspaces } from '../lib/workspaceSummary';
import { deletedNameFromState } from '../lib/workspaceDetail';
import {
  filterWorkspaces,
  isDefaultFilter,
  logoOf,
  monthUsageCellOf,
  rowActions,
  sizeCellOf,
  sizeFilterOptions,
  sortWorkspaces,
} from '../lib/workspaceTable';
import {
  availableActions,
  tableStatusHintOf,
  toDisplayStatus,
} from '../lib/workspaceStatus';
import {
  useWorkspaceFilter,
  type WorkspaceFilterHandle,
} from './useWorkspaceFilter';
import { useLayoutMonthUsageContext } from './useLayoutMonthUsageContext';
import { useMinuteClock } from './useMinuteClock';
import { useWorkspaceList, type WorkspaceListHandle } from './useWorkspaceList';
import { useQuotaContext } from './useQuotaContext';
import { useWorkspacePricesContext } from './useWorkspacePricesContext';
import { useWorkspaceSizesContext } from './useWorkspaceSizesContext';

/** 삭제 모달이 그릴 대상. 렌더마다 지금 목록에서 다시 계산한다. */
export type DeleteDialogTarget = {
  name: string;
  size: string;
  /** 020 버튼 조건의 삭제가 켜져 있는지. */
  canDelete: boolean;
};

/** 목록 화면 hook의 결과. */
export type WorkspaceTableHandle = {
  list: WorkspaceListHandle;
  filter: WorkspaceFilterHandle;
  /** 조건에 맞는 행(정렬 순서). */
  rows: readonly WorkspaceTableRow[];
  /** 전체 항목 수. */
  total: number;
  /** 크기 필터의 "모든 크기" 뒤 선택지(040 SPEC "선택지 순서"). */
  sizeOptions: readonly string[];
  /** 조건이 기본값이 아니면 true("N개 중 M개"·"조건 지우기"를 보인다). */
  filtered: boolean;
  titleRef: RefObject<HTMLHeadingElement | null>;
  searchInputRef: RefObject<HTMLInputElement | null>;
  /** 조건을 지우고 초점을 검색칸으로. */
  clearFilter: () => void;
  /** 표에 넘길 등록 함수(늘 같은 함수). */
  registerName: (name: string, element: HTMLElement | null) => void;
  registerMenu: (name: string, element: HTMLButtonElement | null) => void;
  /** 표를 감싼 요소의 초점 이벤트. 초점이 있던 행이 사라지는지 보려고 쓴다. */
  onTableFocus: (event: FocusEvent<HTMLElement>) => void;
  onTableBlur: (event: FocusEvent<HTMLElement>) => void;
  deleteTarget: DeleteDialogTarget | null;
  requestDelete: (name: string) => void;
  confirmDelete: () => void;
  cancelDelete: () => void;
  /** "{M}월 사용" 열 머리 글자(042). 사용량 응답의 달, 없으면 브라우저 시계의 UTC 달. */
  usageColumnLabel: string;
  /** 표 아래 "실행 여유와 요금" 카드의 글자(039). 사이드바와 같은 요약, 쿼터·크기 목록으로 센 실행 여유. */
  guide: CapacityGuideView;
};

/** 모달이 닫힌 뒤 초점을 줄 곳. 모달이 열린 동안에는 바깥이 inert라 닫힌 뒤에 옮긴다. */
type PendingFocus = { kind: 'menu' | 'row' | 'title'; name: string };

/**
 * 목록 화면(표)의 상태와 흐름. 동작은 `useWorkspaceList`, 조건은 `useWorkspaceFilter`, 단가는 레이아웃 Context에서
 * 받아 행을 만든다. 삭제 모달의 대상과 초점 규칙(SPEC "반응형·접근성" 초점)도 여기서 정한다. 상세 화면에서
 * 삭제하고 왔으면(`location.state`의 `deletedWorkspace`) 삭제 성공 토스트를 띄운다(027 PLAN).
 */
export function useWorkspaceTable(): WorkspaceTableHandle {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  // 이름별 행 요소(이름 링크). 표가 등록한다.
  const nameElsRef = useRef(new Map<string, HTMLElement>());
  const menuElsRef = useRef(new Map<string, HTMLButtonElement>());

  /** 동작이 시작되면 꺼질 버튼 대신 그 행의 이름 칸으로(표에 없으면 그대로). */
  const onActionStarted = useCallback((name: string) => {
    nameElsRef.current.get(name)?.focus();
  }, []);

  const list = useWorkspaceList({ onActionStarted });
  const prices = useWorkspacePricesContext();
  const quota = useQuotaContext().state;
  const sizes = useWorkspaceSizesContext();
  const { items, busy, load } = list.state;
  // URL `size` 판정 기준: 크기 목록과 목록 항목을 모두 받았을 때만(040 SPEC "크기 값 검증").
  const validSizes = useMemo(
    () =>
      sizes === null || load !== 'ready'
        ? null
        : new Set([...sizes.keys(), ...items.map((ws) => ws.size)]),
    [sizes, load, items],
  );
  const filter = useWorkspaceFilter({ validSizes });
  const selectedSize = filter.filter.size;
  const sizeOptions = useMemo(
    () =>
      sizeFilterOptions({
        apiSizes: sizes === null ? null : [...sizes.keys()],
        itemSizes: items.map((ws) => ws.size),
        selected: selectedSize,
      }),
    [sizes, items, selectedSize],
  );

  // 사이드바와 같은 함수로 센다(레이아웃 요약은 Context가 없어 한 번 더 부른다, 039 PLAN).
  const guide = useMemo(
    () =>
      capacityGuideView({
        quota,
        sizes: sizes === null ? null : [...sizes.values()],
        summary: summarizeWorkspaces({ items, prices }),
      }),
    [quota, sizes, items, prices],
  );

  // 상세 화면에서 삭제하고 왔다: 성공 토스트, 제목 초점, 그리고 state를 지운다(history state는 새로 고쳐도
  // 남아 토스트가 다시 뜬다). 같은 경로·쿼리로 `replace`하므로 필터 조건은 그대로다. 처리한 `location.key`를
  // 기억해 한 번만 처리한다(StrictMode의 두 번째 effect는 transition으로 늦게 반영되는 `replace` 전이라 같은
  // state를 다시 본다).
  const location = useLocation();
  const navigate = useNavigate();
  const handledKeyRef = useRef<string | null>(null);
  const { notifyDeleted } = list;
  useEffect(() => {
    const deletedName = deletedNameFromState(location.state);
    if (deletedName === null || handledKeyRef.current === location.key) return;
    handledKeyRef.current = location.key;
    notifyDeleted(deletedName);
    titleRef.current?.focus({ preventScroll: true });
    void navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: null },
    );
  }, [location, navigate, notifyDeleted]);

  // 만든 시각 칸("N분 전")을 폴링과 상관없이 1분마다 다시 계산한다(041 SPEC "만든 시각 칸").
  const now = useMinuteClock();
  const monthUsage = useLayoutMonthUsageContext();
  const usages = monthUsage?.workspaces ?? null;
  const rows = useMemo<WorkspaceTableRow[]>(
    () =>
      sortWorkspaces({
        items: filterWorkspaces(items, filter.filter),
        sort: filter.sort,
        usages,
      }).map((ws) => ({
        name: ws.name,
        size: sizeCellOf({ size: ws.size, sizes }),
        status: toDisplayStatus(ws),
        hint: tableStatusHintOf(ws),
        logo: logoOf(ws.type),
        createdAt: createdAtViewOf({ date: ws.createdAt, now }),
        monthUsage: monthUsageCellOf(
          usages === null
            ? null
            : selectMonthUsage({
                workspaces: usages,
                name: ws.name,
                createdAt: ws.createdAt,
              }),
        ),
        actions: rowActions(ws, busy.includes(ws.name)),
      })),
    [items, busy, filter.filter, filter.sort, sizes, usages, now],
  );
  const usageColumnLabel = formatMonthUsageLabel(
    monthUsage?.month ?? currentKoreaMonth(new Date(now)),
  );

  const registerName = useCallback(
    (name: string, element: HTMLElement | null) => {
      if (element === null) nameElsRef.current.delete(name);
      else nameElsRef.current.set(name, element);
    },
    [],
  );
  const registerMenu = useCallback(
    (name: string, element: HTMLButtonElement | null) => {
      if (element === null) menuElsRef.current.delete(name);
      else menuElsRef.current.set(name, element);
    },
    [],
  );

  const { clear } = filter;
  const clearFilter = useCallback(() => {
    clear();
    searchInputRef.current?.focus();
  }, [clear]);

  // 초점이 들어 있는 행의 이름. 그 행이 표에서 사라지면(삭제, 필터에서 빠짐) 초점이 페이지 처음으로
  // 사라진다. 그때만 목록 제목으로 옮긴다(스크롤은 건드리지 않는다).
  const focusedRowRef = useRef<string | null>(null);
  // 행은 `WorkspaceTable`이 `data-row-name`으로 표시한다.
  const onTableFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    const row = event.target.closest<HTMLElement>('[data-row-name]');
    focusedRowRef.current = row?.dataset.rowName ?? null;
  }, []);
  const onTableBlur = useCallback((event: FocusEvent<HTMLElement>) => {
    const row = event.target.closest('[data-row-name]');
    if (row === null) return;
    // 행 밖으로 나가면 지운다. 다른 요소가 없어도(빈 곳 클릭) 행이 아직 화면에 있으면 유저가 떠난 것이다.
    // 행이 지워지며 잃는 초점은 남겨 둔다.
    const next = event.relatedTarget;
    const left = next === null ? row.isConnected : !row.contains(next);
    if (left) focusedRowRef.current = null;
  }, []);
  useEffect(() => {
    const focused = focusedRowRef.current;
    if (focused === null || rows.some((row) => row.name === focused)) return;
    focusedRowRef.current = null;
    if (document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [rows]);

  // 삭제 모달. 이름 하나만 갖고 대상·켜짐은 렌더마다 지금 목록에서 계산한다(폴링이 바꾼다).
  const [deleteName, setDeleteName] = useState<string | null>(null);
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  const deleteWs =
    deleteName === null
      ? undefined
      : items.find((ws) => ws.name === deleteName);
  // 열려 있는 동안 항목이 목록에서 사라지면(이미 지워졌다) 닫는다. 렌더 중에 맞춘다.
  if (deleteName !== null && deleteWs === undefined) {
    setDeleteName(null);
  }
  const deleteTarget = useMemo<DeleteDialogTarget | null>(
    () =>
      deleteWs === undefined
        ? null
        : {
            name: deleteWs.name,
            size: deleteWs.size,
            canDelete:
              availableActions(deleteWs, busy.includes(deleteWs.name))
                .delete === 'enabled',
          },
    [deleteWs, busy],
  );

  const requestDelete = useCallback((name: string) => {
    // 사라짐으로 닫히면 돌아갈 행이 없다. 취소·삭제가 이 값을 바꾼다.
    pendingFocusRef.current = { kind: 'title', name };
    setDeleteName(name);
  }, []);
  const cancelDelete = useCallback(() => {
    if (deleteName !== null) {
      pendingFocusRef.current = { kind: 'menu', name: deleteName };
    }
    setDeleteName(null);
  }, [deleteName]);
  const { remove } = list;
  const confirmDelete = useCallback(() => {
    if (deleteName === null) return;
    // 모달을 먼저 닫고 요청한다. 시작되면 행 이름 칸, 아니면 `⋯` 버튼으로(취소와 같다).
    const started = remove(deleteName);
    pendingFocusRef.current = {
      kind: started ? 'row' : 'menu',
      name: deleteName,
    };
    setDeleteName(null);
  }, [deleteName, remove]);

  // 모달이 DOM에서 빠진 뒤(inert가 풀림) 초점을 옮긴다. 대상이 표에 없으면 목록 제목으로.
  useEffect(() => {
    if (deleteName !== null) return;
    const pending = pendingFocusRef.current;
    if (pending === null) return;
    pendingFocusRef.current = null;
    const element =
      pending.kind === 'row'
        ? nameElsRef.current.get(pending.name)
        : pending.kind === 'menu'
          ? menuElsRef.current.get(pending.name)
          : undefined;
    if (element?.isConnected) element.focus();
    else titleRef.current?.focus({ preventScroll: true });
  }, [deleteName]);

  return {
    list,
    filter,
    rows,
    sizeOptions,
    total: items.length,
    filtered: !isDefaultFilter(filter.filter),
    titleRef,
    searchInputRef,
    clearFilter,
    registerName,
    registerMenu,
    onTableFocus,
    onTableBlur,
    deleteTarget,
    requestDelete,
    confirmDelete,
    cancelDelete,
    usageColumnLabel,
    guide,
  };
}

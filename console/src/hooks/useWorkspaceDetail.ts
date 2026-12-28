import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import type { ErrorDetail } from '../errors/AppError';
import { selectMonthUsage } from '../lib/monthUsageSelection';
import {
  toDetailView,
  type DeletedWorkspaceState,
} from '../lib/workspaceDetail';
import { availableActions } from '../lib/workspaceStatus';
import type { MonthUsageView } from '../types/usage';
import type { WorkspaceDetailView } from '../types/workspace';
import { useCurrentMonthUsage } from './useCurrentMonthUsage';
import { useWorkspaceCopy, type CopiedState } from './useWorkspaceCopy';
import { useWorkspaceList } from './useWorkspaceList';
import { useWorkspacePricesContext } from './useWorkspacePricesContext';
import { useWorkspaceSizesContext } from './useWorkspaceSizesContext';
import type { DeleteDialogTarget } from './useWorkspaceTable';

/** 상세 화면 상태(027 SPEC "화면 상태"). 갱신 실패 안내는 `refreshFailed`로 따로 준다. */
export type WorkspaceDetailScreen =
  | { kind: 'loading' }
  | { kind: 'failed'; error: ErrorDetail | null }
  | { kind: 'notFound' }
  | { kind: 'detail'; view: WorkspaceDetailView; usage: MonthUsageView };

/** 상세 화면 hook의 결과. */
export type WorkspaceDetailHandle = {
  /** 주소의 workspace 이름. */
  name: string;
  screen: WorkspaceDetailScreen;
  /** 처음 불러오기 뒤의 갱신이 실패했다(마지막 값은 그대로 보인다). */
  refreshFailed: boolean;
  /** 화면 제목(`h1`). 동작 시작·항목 사라짐 뒤 초점 대상. */
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** 처음 불러오기 실패에서 다시 부른다(초점은 제목으로). */
  retry: () => void;
  /** 아래 동작은 클릭 핸들러에서 await 없이 부른다(열기는 빈 탭, 복사는 Safari 때문). */
  open: () => void;
  start: () => void;
  stop: () => void;
  copyUrl: () => void;
  copyToken: () => void;
  /** 대상별 복사됨(성공 뒤 2초, 053). */
  copied: CopiedState;
  /** 접속 카드의 숨긴 `role="status"` 문장(없으면 null). */
  copyAnnouncement: string | null;
  retryUsage: () => void;
  /** `⋯` 버튼 요소 등록(모달을 취소로 닫은 뒤 초점). 늘 같은 함수. */
  registerMenu: (element: HTMLButtonElement | null) => void;
  deleteTarget: DeleteDialogTarget | null;
  requestDelete: () => void;
  confirmDelete: () => void;
  cancelDelete: () => void;
};

/**
 * workspace 상세 화면(`/workspaces/:name`)의 상태와 흐름. 상태는 레이아웃의 목록 폴링에서 이름으로 고르고
 * (상세 API를 폴링하지 않는다), 동작은 `useWorkspaceList`, 복사는 `useWorkspaceCopy`, 이번 달 사용은
 * `useCurrentMonthUsage`가 맡는다. 삭제가 받아들여지면 목록으로 옮기고 목록 화면이 성공 토스트를 띄운다.
 * 이름이 바뀌면 상태(모달, 진행 중인 요청)가 남지 않게 page를 `key={name}`으로 다시 마운트한다(027 PLAN).
 */
export function useWorkspaceDetail(): WorkspaceDetailHandle {
  const name = useParams().name ?? '';
  const navigate = useNavigate();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const menuElRef = useRef<HTMLButtonElement | null>(null);

  /** 동작이 시작되면 주 버튼이 바뀌거나 꺼지므로 제목으로 옮긴다(SPEC "초점"). */
  const onActionStarted = useCallback(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  /** 삭제가 받아들여지면 목록으로. 목록 화면이 state를 보고 성공 토스트를 띄운다(옮긴 뒤라 지워지지 않는다). */
  const onDeleted = useCallback(
    (deleted: string) => {
      const state: DeletedWorkspaceState = { deletedWorkspace: deleted };
      void navigate('/', { replace: true, state });
    },
    [navigate],
  );

  const list = useWorkspaceList({ onActionStarted, onDeleted });
  const copy = useWorkspaceCopy();
  const usage = useCurrentMonthUsage();
  const prices = useWorkspacePricesContext();
  const sizes = useWorkspaceSizesContext();
  const { state } = list;
  const ws = state.items.find((item) => item.name === name);
  const busy = state.busy.includes(name);

  const screen = useMemo<WorkspaceDetailScreen>(() => {
    if (state.load === 'loading') return { kind: 'loading' };
    if (state.load === 'failed') {
      return { kind: 'failed', error: state.loadError };
    }
    if (ws === undefined) return { kind: 'notFound' };
    const view = toDetailView({
      ws,
      prices,
      sizes,
      busy,
      copyingToken: copy.copyingToken,
    });
    const usageView: MonthUsageView =
      usage.state.status === 'ready'
        ? {
            status: 'ready',
            selection: selectMonthUsage({
              workspaces: usage.state.workspaces,
              name: ws.name,
              createdAt: ws.createdAt,
            }),
          }
        : usage.state;
    return { kind: 'detail', view, usage: usageView };
  }, [
    state.load,
    state.loadError,
    ws,
    prices,
    sizes,
    busy,
    copy.copyingToken,
    usage.state,
  ]);

  // 보고 있던 항목이 사라지면(삭제 완료) 찾을 수 없음이 된다. 초점이 사라진 버튼에 있었으면 제목으로.
  const found = ws !== undefined;
  useEffect(() => {
    if (found || state.load !== 'ready') return;
    if (document.activeElement === document.body) {
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [found, state.load]);

  const { retry: listRetry, open, start, stop } = list;
  const retry = useCallback(() => {
    // 누르면 버튼이 사라지므로 제목으로 옮긴다(목록 화면과 같다).
    titleRef.current?.focus({ preventScroll: true });
    listRetry();
  }, [listRetry]);

  const openThis = useCallback(() => void open(name), [open, name]);
  const startThis = useCallback(() => void start(name), [start, name]);
  const stopThis = useCallback(() => void stop(name), [stop, name]);

  const url = ws?.url ?? null;
  const { copyUrl: copyUrlOf, copyToken: copyTokenOf } = copy;
  const copyUrl = useCallback(() => {
    if (url !== null) copyUrlOf(name, url);
  }, [copyUrlOf, name, url]);
  const copyToken = useCallback(() => copyTokenOf(name), [copyTokenOf, name]);

  const registerMenu = useCallback((element: HTMLButtonElement | null) => {
    menuElRef.current = element;
  }, []);

  // 삭제 모달. 열림만 갖고 대상·켜짐은 렌더마다 지금 목록에서 계산한다(026과 같다).
  const [deleteOpen, setDeleteOpen] = useState(false);
  // 모달이 닫힌 뒤 초점을 줄 곳. 열린 동안 바깥이 inert라 닫힌 뒤에 옮긴다.
  const pendingFocusRef = useRef<'menu' | 'title' | null>(null);
  // 열려 있는 동안 항목이 사라지면(이미 지워졌다) 닫는다. 렌더 중에 맞춘다.
  if (deleteOpen && ws === undefined) {
    setDeleteOpen(false);
  }
  const deleteTarget = useMemo<DeleteDialogTarget | null>(
    () =>
      !deleteOpen || ws === undefined
        ? null
        : {
            name: ws.name,
            size: ws.size,
            canDelete: availableActions(ws, busy).delete === 'enabled',
          },
    [deleteOpen, ws, busy],
  );
  const requestDelete = useCallback(() => {
    // 사라짐으로 닫히면 돌아갈 버튼이 없다. 취소·삭제가 이 값을 바꾼다.
    pendingFocusRef.current = 'title';
    setDeleteOpen(true);
  }, []);
  const cancelDelete = useCallback(() => {
    pendingFocusRef.current = 'menu';
    setDeleteOpen(false);
  }, []);
  const { remove } = list;
  const confirmDelete = useCallback(() => {
    // 시작되면 제목(onActionStarted도 옮기지만 모달이 닫힌 뒤 다시 옮긴다), 아니면 `⋯` 버튼(취소와 같다).
    pendingFocusRef.current = remove(name) ? 'title' : 'menu';
    setDeleteOpen(false);
  }, [remove, name]);
  useEffect(() => {
    if (deleteOpen) return;
    const pending = pendingFocusRef.current;
    if (pending === null) return;
    pendingFocusRef.current = null;
    const menu = menuElRef.current;
    if (pending === 'menu' && menu?.isConnected) menu.focus();
    else titleRef.current?.focus({ preventScroll: true });
  }, [deleteOpen]);

  return {
    name,
    screen,
    refreshFailed: state.refreshFailed,
    titleRef,
    retry,
    open: openThis,
    start: startThis,
    stop: stopThis,
    copyUrl,
    copyToken,
    copied: copy.copied,
    copyAnnouncement: copy.announcement,
    retryUsage: usage.retry,
    registerMenu,
    deleteTarget,
    requestDelete,
    confirmDelete,
    cancelDelete,
  };
}

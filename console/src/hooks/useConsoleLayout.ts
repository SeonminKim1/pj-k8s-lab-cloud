import {
  useCallback,
  useMemo,
  useRef,
  type MouseEvent,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { workspaceMenuCurrent } from '../lib/workspaceDetail';
import { pricesBySize, summarizeWorkspaces } from '../lib/workspaceSummary';
import type { Toast } from '../types/toast';
import type { MonthlyTotal, UsageReport } from '../types/usage';
import type { WorkspaceSizeOption, WorkspaceSummary } from '../types/workspace';
import { useCurrentUser, type CurrentUserHandle } from './useCurrentUser';
import { useLayoutMonthUsage } from './useLayoutMonthUsage';
import { useQuota, type QuotaHandle } from './useQuota';
import {
  useSidebarDisclosure,
  type SidebarDisclosure,
} from './useSidebarDisclosure';
import {
  useWorkspacePolling,
  type WorkspacePollingHandle,
} from './useWorkspacePolling';
import { useToasts, type ToastsHandle } from './useToasts';
import { useWorkspaceSizes } from './useWorkspaceSizes';

/** 레이아웃 page가 그리는 데 쓰는 값. */
export type ConsoleLayoutHandle = {
  user: CurrentUserHandle;
  /** 화면에 Context로 넘기는 목록 폴링. */
  polling: WorkspacePollingHandle;
  summary: WorkspaceSummary;
  /** 크기별 시간당 단가(받기 전·실패면 null). 화면에 Context로 넘긴다. */
  prices: ReadonlyMap<string, number> | null;
  /** 크기 목록 전체(받기 전·실패면 null). 상세 화면의 사양에 Context로 넘긴다. */
  sizes: ReadonlyMap<string, WorkspaceSizeOption> | null;
  /** 사이드바 "Workspace" 메뉴의 `aria-current`(목록 `page`, 상세 `true`, 그 밖 null). */
  workspaceMenuCurrent: 'page' | 'true' | null;
  /** 토스트 목록·멈춤과 Context에 넣을 `api`. */
  toasts: ToastsHandle;
  /** 토스트 닫기 버튼: 초점을 화면 제목으로 옮긴 뒤 닫는다(버튼과 함께 초점이 사라지지 않게). */
  dismissToast: (toast: Toast) => void;
  /**
   * 토스트 다음 동작 버튼: 닫고, 화면을 옮기지 않는 동작이면 초점을 화면 제목으로 먼저 옮긴 뒤 `run`을 부른다.
   * 다시 시도로 동작이 시작되면 목록 화면이 초점을 그 행으로 다시 옮긴다(SPEC "돌아갈 곳이 없으면 목록 제목").
   */
  runToastAction: (toast: Toast) => void;
  /** 이번 달 사용량 응답(모르면 null). 목록의 "{M}월 사용" 열에 Context로 넘긴다(042). */
  layoutMonthUsage: UsageReport | null;
  /** 상단바의 그 달 합계. `layoutMonthUsage`에서 만든다. */
  monthlyTotal: MonthlyTotal | null;
  /** 쿼터(사이드바 전체 개수 줄, 사용량 화면). 화면에 Context로 넘긴다. */
  quota: QuotaHandle;
  sidebar: SidebarDisclosure;
  /** 요약 패널 제목("실행 현황"). 요약 "다시 시도" 뒤 초점 대상. */
  summaryTitleRef: RefObject<HTMLHeadingElement | null>;
  /** 요약 패널의 "다시 시도": 초점을 제목으로 옮기고 목록 처음 불러오기를 다시 한다. */
  retrySummary: () => void;
  /**
   * 계정 메뉴의 "사용량 보기": `/usage`로 이동(`push`. 이미 `/usage`면 `replace`). 사이드바 링크와 같다(037 SPEC
   * "사용자 동작").
   */
  showUsage: () => void;
  /** 본문(`<main>`). 건너뛰기 링크의 초점 대상. */
  mainRef: RefObject<HTMLElement | null>;
  /**
   * "본문으로 건너뛰기": 기본 동작(주소에 `#` 붙이기)을 막고 초점만 본문으로 옮긴다. 해시 이동은 방문 기록을
   * 하나 늘리고 location을 바꿔 좁은 화면의 사이드바를 닫는다.
   */
  skipToMain: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** 레이아웃의 데이터와 흐름을 묶는다(page는 hook 하나만 부른다). */
export function useConsoleLayout(): ConsoleLayoutHandle {
  const user = useCurrentUser();
  const polling = useWorkspacePolling();
  const sizes = useWorkspaceSizes();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const toasts = useToasts();
  const layoutMonthUsage = useLayoutMonthUsage();
  const monthlyTotal = useMemo<MonthlyTotal | null>(
    () =>
      layoutMonthUsage === null
        ? null
        : {
            month: layoutMonthUsage.month,
            amount: layoutMonthUsage.total.amount,
          },
    [layoutMonthUsage],
  );
  const quota = useQuota({
    load: polling.state.load,
    items: polling.state.items,
  });
  const sidebar = useSidebarDisclosure();
  const summaryTitleRef = useRef<HTMLHeadingElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  const prices = useMemo(
    () => (sizes === null ? null : pricesBySize([...sizes.values()])),
    [sizes],
  );
  const items = polling.state.items;
  const summary = useMemo(
    () => summarizeWorkspaces({ items, prices }),
    [items, prices],
  );

  const { retry } = polling;
  const retrySummary = useCallback(() => {
    // 누르면 버튼이 사라지므로 초점을 늘 보이는 제목으로 옮긴다(SPEC "사이드바 요약 패널").
    summaryTitleRef.current?.focus();
    retry();
  }, [retry]);

  // 화면 제목은 화면마다 하나인 `h1`(PageHeader, `tabIndex=-1`)이다. 화면이 ref를 넘기지 않게 본문에서 찾는다.
  // 제목이 없는 화면(이후에 생길 화면 등)이면 본문(`tabIndex=-1`)으로 물러나 초점이 body로 떨어지지 않게 한다.
  const focusPageTitle = useCallback(() => {
    const main = mainRef.current;
    if (main === null) return;
    (main.querySelector<HTMLElement>('h1[tabindex]') ?? main).focus({
      preventScroll: true,
    });
  }, []);

  const { dismiss } = toasts;
  const dismissToast = useCallback(
    (toast: Toast) => {
      focusPageTitle();
      dismiss(toast.id);
    },
    [dismiss, focusPageTitle],
  );
  const runToastAction = useCallback(
    (toast: Toast) => {
      const { action } = toast;
      if (action === null) return;
      if (!action.navigates) focusPageTitle();
      dismiss(toast.id);
      action.run();
    },
    [dismiss, focusPageTitle],
  );

  // 이미 `/usage`(쿼리 없음)면 기록을 늘리지 않고 바꾼다. 사이드바 링크(`<Link>`)가 같은 위치에서 하는 것과 같다.
  const atUsage = pathname + search === '/usage';
  const showUsage = useCallback(() => {
    void navigate('/usage', { replace: atUsage });
  }, [navigate, atUsage]);

  const skipToMain = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mainRef.current?.focus();
  }, []);

  return {
    user,
    polling,
    summary,
    prices,
    sizes,
    workspaceMenuCurrent: workspaceMenuCurrent(pathname),
    toasts,
    dismissToast,
    runToastAction,
    layoutMonthUsage,
    monthlyTotal,
    quota,
    sidebar,
    summaryTitleRef,
    retrySummary,
    showUsage,
    mainRef,
    skipToMain,
  };
}

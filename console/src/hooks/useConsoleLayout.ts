import {
  useCallback,
  useMemo,
  useRef,
  type MouseEvent,
  type RefObject,
} from 'react';
import { summarizeWorkspaces } from '../lib/workspaceSummary';
import type { MonthlyTotal } from '../types/usage';
import type { WorkspaceSummary } from '../types/workspace';
import { useCurrentUser, type CurrentUserHandle } from './useCurrentUser';
import { useMonthlyTotal } from './useMonthlyTotal';
import {
  useSidebarDisclosure,
  type SidebarDisclosure,
} from './useSidebarDisclosure';
import {
  useWorkspacePolling,
  type WorkspacePollingHandle,
} from './useWorkspacePolling';
import { useWorkspaceSizes } from './useWorkspaceSizes';

/** 레이아웃 page가 그리는 데 쓰는 값. */
export type ConsoleLayoutHandle = {
  user: CurrentUserHandle;
  /** 화면에 Context로 넘기는 목록 폴링. */
  polling: WorkspacePollingHandle;
  summary: WorkspaceSummary;
  monthlyTotal: MonthlyTotal | null;
  sidebar: SidebarDisclosure;
  /** 요약 패널 제목("실행 현황"). 요약 "다시 시도" 뒤 초점 대상. */
  summaryTitleRef: RefObject<HTMLHeadingElement | null>;
  /** 요약 패널의 "다시 시도": 초점을 제목으로 옮기고 목록 처음 불러오기를 다시 한다. */
  retrySummary: () => void;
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
  const prices = useWorkspaceSizes();
  const monthlyTotal = useMonthlyTotal();
  const sidebar = useSidebarDisclosure();
  const summaryTitleRef = useRef<HTMLHeadingElement>(null);
  const mainRef = useRef<HTMLElement>(null);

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

  const skipToMain = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    mainRef.current?.focus();
  }, []);

  return {
    user,
    polling,
    summary,
    monthlyTotal,
    sidebar,
    summaryTitleRef,
    retrySummary,
    mainRef,
    skipToMain,
  };
}

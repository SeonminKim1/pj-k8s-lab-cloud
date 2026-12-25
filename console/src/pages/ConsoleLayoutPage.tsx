import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { AppSidebar } from '../components/AppSidebar';
import { AppTopBar } from '../components/AppTopBar';
import { ToastRegion } from '../components/ToastRegion';
import { useConsoleLayout } from '../hooks/useConsoleLayout';
import { LayoutMonthUsageContext } from '../hooks/useLayoutMonthUsageContext';
import { QuotaContext } from '../hooks/useQuotaContext';
import { ToastContext } from '../hooks/useToastContext';
import { WorkspacePricesContext } from '../hooks/useWorkspacePricesContext';
import { WorkspaceSizesContext } from '../hooks/useWorkspaceSizesContext';
import { WorkspacePollingContext } from '../hooks/useWorkspacePollingContext';
import styles from './ConsoleLayoutPage.module.css';

const SIDEBAR_ID = 'console-sidebar';
const MAIN_ID = 'console-main';

/**
 * 로그인 필요 화면의 레이아웃 라우트(`docs/025-ui-console-layout/spec.md`): 본문 건너뛰기 링크, 상단바,
 * 사이드바, 본문(`<Outlet />`), 토스트 영역. workspace 목록 폴링·크기별 단가·쿼터·이번 달 사용량·토스트 함수를 여기서 만들고
 * Context로 화면에 준다(화면을 옮겨도 이어진다. 토스트는 경로가 바뀌면 지운다). 브레드크럼·페이지 머리는 각
 * 화면이 그린다.
 */
export function ConsoleLayoutPage(): ReactElement {
  const {
    user,
    polling,
    summary,
    prices,
    sizes,
    workspaceMenuCurrent,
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
  } = useConsoleLayout();
  return (
    <WorkspacePollingContext value={polling}>
      <WorkspacePricesContext value={prices}>
        <WorkspaceSizesContext value={sizes}>
          <QuotaContext value={quota}>
            <LayoutMonthUsageContext value={layoutMonthUsage}>
              <ToastContext value={toasts.api}>
                <div className={styles.layout}>
                  <a
                    href={`#${MAIN_ID}`}
                    className={styles.skipLink}
                    onClick={skipToMain}
                  >
                    본문으로 건너뛰기
                  </a>
                  <AppTopBar
                    monthlyTotal={monthlyTotal}
                    menuOpen={sidebar.open}
                    sidebarId={SIDEBAR_ID}
                    menuButtonRef={sidebar.menuButtonRef}
                    onToggleMenu={sidebar.toggle}
                    onMenuKeyDown={sidebar.onKeyDown}
                    user={user.state}
                    onRetryUser={user.retry}
                    onShowUsage={showUsage}
                    onLogout={user.logout}
                  />
                  <div className={styles.body}>
                    <AppSidebar
                      id={SIDEBAR_ID}
                      open={sidebar.open}
                      load={polling.state.load}
                      summary={summary}
                      quota={quota.state}
                      summaryTitleRef={summaryTitleRef}
                      onRetrySummary={retrySummary}
                      onKeyDown={sidebar.onKeyDown}
                      workspaceMenuCurrent={workspaceMenuCurrent}
                    />
                    <main
                      ref={mainRef}
                      id={MAIN_ID}
                      tabIndex={-1}
                      className={styles.main}
                    >
                      <Outlet />
                    </main>
                  </div>
                  <ToastRegion
                    toasts={toasts.toasts}
                    onDismiss={dismissToast}
                    onAction={runToastAction}
                    onHold={toasts.setHold}
                  />
                </div>
              </ToastContext>
            </LayoutMonthUsageContext>
          </QuotaContext>
        </WorkspaceSizesContext>
      </WorkspacePricesContext>
    </WorkspacePollingContext>
  );
}

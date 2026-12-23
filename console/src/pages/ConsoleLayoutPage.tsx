import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { AppSidebar } from '../components/AppSidebar';
import { AppTopBar } from '../components/AppTopBar';
import { useConsoleLayout } from '../hooks/useConsoleLayout';
import { WorkspacePollingContext } from '../hooks/useWorkspacePollingContext';
import styles from './ConsoleLayoutPage.module.css';

const SIDEBAR_ID = 'console-sidebar';
const MAIN_ID = 'console-main';

/**
 * 로그인 필요 화면의 레이아웃 라우트(`docs/025-ui-console-layout/spec.md`): 본문 건너뛰기 링크, 상단바,
 * 사이드바, 본문(`<Outlet />`). workspace 목록 폴링을 여기서 하고 Context로 화면에 준다(화면을 옮겨도
 * 이어진다). 브레드크럼·페이지 머리는 각 화면이 그린다.
 */
export function ConsoleLayoutPage(): ReactElement {
  const {
    user,
    polling,
    summary,
    monthlyTotal,
    sidebar,
    summaryTitleRef,
    retrySummary,
    mainRef,
    skipToMain,
  } = useConsoleLayout();
  return (
    <WorkspacePollingContext value={polling}>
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
        />
        <div className={styles.body}>
          <AppSidebar
            id={SIDEBAR_ID}
            open={sidebar.open}
            load={polling.state.load}
            summary={summary}
            summaryTitleRef={summaryTitleRef}
            onRetrySummary={retrySummary}
            user={user.state}
            onRetryUser={user.retry}
            onLogout={user.logout}
            onKeyDown={sidebar.onKeyDown}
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
      </div>
    </WorkspacePollingContext>
  );
}

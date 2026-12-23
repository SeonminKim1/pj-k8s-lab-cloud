import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { AppHeader } from '../components/AppHeader';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useWorkspacePolling } from '../hooks/useWorkspacePolling';
import { WorkspacePollingContext } from '../hooks/useWorkspacePollingContext';
import styles from './ConsoleLayoutPage.module.css';

/**
 * 로그인 필요 화면의 레이아웃 라우트: 공통 머리글과 본문(`<Outlet />`).
 * workspace 목록 폴링을 여기서 하고 Context로 화면에 준다(화면을 옮겨도 이어진다).
 * T3~T6 동안만 hook 둘을 부른다. T7에서 `useConsoleLayout` 하나로 합친다(task.md).
 */
export function ConsoleLayoutPage(): ReactElement {
  const { state, retry, logout } = useCurrentUser();
  const polling = useWorkspacePolling();
  return (
    <WorkspacePollingContext value={polling}>
      <div className={styles.layout}>
        <AppHeader user={state} onRetry={retry} onLogout={logout} />
        <main className={styles.main}>
          <Outlet />
        </main>
      </div>
    </WorkspacePollingContext>
  );
}

import type { ReactElement } from 'react';
import { Outlet } from 'react-router';
import { AppHeader } from '../components/AppHeader';
import { useCurrentUser } from '../hooks/useCurrentUser';
import styles from './ConsoleLayoutPage.module.css';

/** 로그인 필요 화면의 레이아웃 라우트: 공통 머리글과 본문(`<Outlet />`). */
export function ConsoleLayoutPage(): ReactElement {
  const { state, retry, logout } = useCurrentUser();
  return (
    <div className={styles.layout}>
      <AppHeader user={state} onRetry={retry} onLogout={logout} />
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}

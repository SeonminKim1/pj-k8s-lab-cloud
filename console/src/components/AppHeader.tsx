import type { ReactElement } from 'react';
import { NavLink } from 'react-router';
import type { CurrentUserState } from '../hooks/useCurrentUser';
import styles from './AppHeader.module.css';

export type AppHeaderProps = {
  /** 내 정보 조회 상태(401은 hook이 로그인 화면으로 보내므로 오지 않는다). */
  user: CurrentUserState;
  onRetry: () => void;
  onLogout: () => void;
};

/** 지금 화면의 링크는 굵게·밑줄로도 구분한다(색만으로 구분하지 않는다). */
function linkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? `${styles.link} ${styles.active}` : styles.link;
}

/**
 * 로그인 필요 화면의 공통 머리글: 제품 이름, 화면 링크, 내 이메일 또는 "다시 시도", 로그아웃.
 * 로그인 필요 화면을 더하면 링크도 더한다. 지금 화면 링크에는 `NavLink`가 `aria-current="page"`를 붙인다.
 */
export function AppHeader({
  user,
  onRetry,
  onLogout,
}: AppHeaderProps): ReactElement {
  return (
    <header className={styles.header}>
      <div className={styles.start}>
        <p className={styles.brand}>K8s Lab Console</p>
        <nav aria-label="화면" className={styles.nav}>
          <NavLink to="/" end className={linkClass}>
            Workspace
          </NavLink>
          <NavLink to="/usage" className={linkClass}>
            사용량
          </NavLink>
        </nav>
      </div>
      <div className={styles.account}>
        {user.status === 'ready' && (
          <span className={styles.email}>{user.user.email}</span>
        )}
        {user.status === 'error' && (
          <button
            type="button"
            className={styles.button}
            onClick={onRetry}
            aria-label="내 정보 다시 시도"
          >
            다시 시도
          </button>
        )}
        <button type="button" className={styles.button} onClick={onLogout}>
          로그아웃
        </button>
      </div>
    </header>
  );
}

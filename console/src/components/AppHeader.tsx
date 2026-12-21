import type { ReactElement } from 'react';
import type { CurrentUserState } from '../hooks/useCurrentUser';
import styles from './AppHeader.module.css';

export type AppHeaderProps = {
  /** 내 정보 조회 상태(401은 hook이 로그인 화면으로 보내므로 오지 않는다). */
  user: CurrentUserState;
  onRetry: () => void;
  onLogout: () => void;
};

/** 로그인 필요 화면의 공통 머리글: 제품 이름, 내 이메일 또는 "다시 시도", 로그아웃. */
export function AppHeader({
  user,
  onRetry,
  onLogout,
}: AppHeaderProps): ReactElement {
  return (
    <header className={styles.header}>
      <p className={styles.brand}>K8s Lab Console</p>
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

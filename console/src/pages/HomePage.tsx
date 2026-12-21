import type { ReactElement } from 'react';
import { AuthLayout } from '../components/AuthLayout';
import { FormAlert } from '../components/FormAlert';
import { useCurrentUser } from '../hooks/useCurrentUser';
import styles from './HomePage.module.css';

/** 첫 화면(`/`). 내 이메일과 로그아웃만 보인다. `ui-workspace-list`가 목록으로 바꾼다. */
export function HomePage(): ReactElement {
  const { state, retry, logout } = useCurrentUser();

  return (
    <AuthLayout title="K8s Lab Console" showBrand={false}>
      {state.status === 'loading' && (
        <p className={styles.text}>불러오는 중…</p>
      )}
      {state.status === 'ready' && (
        <p className={styles.text}>
          <span className={styles.label}>이메일</span>
          <span className={styles.email}>{state.user.email}</span>
        </p>
      )}
      {state.status === 'error' && (
        <>
          <FormAlert tone="error" message={state.error.message} />
          <button type="button" className={styles.secondary} onClick={retry}>
            다시 시도
          </button>
        </>
      )}
      <button type="button" className={styles.secondary} onClick={logout}>
        로그아웃
      </button>
    </AuthLayout>
  );
}

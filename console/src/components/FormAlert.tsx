import type { ReactElement, ReactNode } from 'react';
import styles from './FormAlert.module.css';

export type FormAlertProps = {
  /** `error`는 폼 에러, `info`는 들어올 때 받은 안내. */
  tone: 'error' | 'info';
  message: string;
  /** 문구 뒤에 붙일 링크 등. */
  children?: ReactNode;
};

/** 스크린 리더가 바로 읽는 폼 위 문구(`role="alert"`). */
export function FormAlert({
  tone,
  message,
  children,
}: FormAlertProps): ReactElement {
  return (
    <div role="alert" className={`${styles.alert} ${styles[tone]}`}>
      {message}
      {children !== undefined && <> {children}</>}
    </div>
  );
}

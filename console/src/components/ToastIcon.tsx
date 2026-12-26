import type { ReactElement } from 'react';
import type { ToastTone } from '../types/toast';
import styles from './ToastIcon.module.css';

export type ToastIconProps = {
  tone: ToastTone;
};

/**
 * 토스트 종류 아이콘(050): 안내는 브랜드색 원 안의 "i", 실패는 위험색 원 안의 "!". 장식이다(종류는 제목 문장으로도
 * 알 수 있다). 색은 CSS가 토큰으로 칠한다.
 */
export function ToastIcon({ tone }: ToastIconProps): ReactElement {
  return (
    <svg
      className={`${styles.icon} ${styles[tone]}`}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      <circle className={styles.circle} cx="10" cy="10" r="10" />
      {tone === 'info' ? (
        <>
          <circle className={styles.mark} cx="10" cy="5.6" r="1.4" />
          <rect
            className={styles.mark}
            x="8.8"
            y="8.4"
            width="2.4"
            height="7"
            rx="1.2"
          />
        </>
      ) : (
        <>
          <rect
            className={styles.mark}
            x="8.8"
            y="4.2"
            width="2.4"
            height="7.4"
            rx="1.2"
          />
          <circle className={styles.mark} cx="10" cy="14.6" r="1.4" />
        </>
      )}
    </svg>
  );
}

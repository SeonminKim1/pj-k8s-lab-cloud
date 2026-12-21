import type { ReactElement } from 'react';
import styles from './SubmitButton.module.css';

export type SubmitButtonProps = {
  label: string;
  busyLabel: string;
  busy: boolean;
};

/**
 * 폼 제출 버튼. 처리 중에는 `aria-disabled`로 잠그고 클릭 제출을 막는다.
 * `disabled`를 쓰지 않는 것은 초점이 페이지 밖으로 빠져 키보드 유저가 위치를 잃기 때문이다.
 */
export function SubmitButton({
  label,
  busyLabel,
  busy,
}: SubmitButtonProps): ReactElement {
  return (
    <button
      type="submit"
      className={styles.button}
      aria-disabled={busy}
      onClick={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      {busy ? busyLabel : label}
    </button>
  );
}

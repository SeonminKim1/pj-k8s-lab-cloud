import type { ReactElement } from 'react';
import styles from './NoticeBar.module.css';
import { Button } from './Button';

export type NoticeBarProps = {
  /** null이면 아무것도 보이지 않는다(영역은 남겨 둔다). */
  message: string | null;
  /** 있고 문구가 있으면 닫기 버튼을 보인다. */
  onDismiss?: () => void;
  /** `error`는 붉은 색으로 보인다(기본 `info`). */
  tone?: 'info' | 'error';
};

/**
 * 목록 위 한 줄 알림. 동작 결과와 갱신 실패 안내가 함께 쓴다.
 * `role="status"` 영역은 문구가 없어도 항상 그려 둔다. 내용과 함께 새로 붙인 live region은
 * 화면 읽기 도구가 읽지 않는 일이 많다. 닫기 버튼은 영역 밖에 두어 문구와 함께 읽히지 않게 한다.
 */
export function NoticeBar({
  message,
  onDismiss,
  tone = 'info',
}: NoticeBarProps): ReactElement {
  return (
    <div
      className={message === null ? undefined : `${styles.bar} ${styles[tone]}`}
    >
      <div role="status" className={styles.message}>
        {message}
      </div>
      {message !== null && onDismiss !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onDismiss}
          aria-label="알림 닫기"
        >
          닫기
        </Button>
      )}
    </div>
  );
}

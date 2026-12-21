import type { ReactElement } from 'react';
import type { DisplayStatus } from '../types/workspace';
import styles from './StatusBadge.module.css';

export type StatusBadgeProps = {
  status: DisplayStatus;
};

const LABELS: Record<DisplayStatus, string> = {
  deleting: '삭제 중',
  failed: '실패',
  stopping: '중지 중',
  starting: '시작 중',
  pending: '준비 중',
  running: '실행 중',
  stopped: '중지됨',
  unknown: '알 수 없음',
};

/** 표시 상태 배지. 색만으로 구분하지 않게 글자를 함께 보인다. */
export function StatusBadge({ status }: StatusBadgeProps): ReactElement {
  return (
    <span className={`${styles.badge} ${styles[status]}`}>
      {LABELS[status]}
    </span>
  );
}

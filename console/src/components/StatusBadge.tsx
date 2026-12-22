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

/** 상태가 바뀌는 중이라 앞 표시를 도는 표시로 그리는 상태. */
const TRANSITIONING: ReadonlySet<DisplayStatus> = new Set([
  'pending',
  'starting',
  'stopping',
  'deleting',
]);

/**
 * 표시 상태 배지. 색만으로 구분하지 않게 글자를 함께 보인다.
 * 앞 표시(점·도는 표시)는 장식이라 화면 읽기에서 숨긴다. 읽히는 것은 문구뿐이다.
 */
export function StatusBadge({ status }: StatusBadgeProps): ReactElement {
  const mark = TRANSITIONING.has(status) ? styles.spinner : styles.dot;
  return (
    <span className={`${styles.badge} ${styles[status]}`}>
      <span className={mark} aria-hidden="true" />
      {LABELS[status]}
    </span>
  );
}

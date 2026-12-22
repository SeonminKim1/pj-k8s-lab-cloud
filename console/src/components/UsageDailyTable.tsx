import type { ReactElement } from 'react';
import {
  daysWithUsage,
  formatAmount,
  formatDayLabel,
  formatDuration,
} from '../lib/usageFormat';
import type { UsageDay } from '../types/usage';
import styles from './UsageTable.module.css';

export type UsageDailyTableProps = {
  days: readonly UsageDay[];
};

/**
 * 차트와 같은 값을 표로 둔다(쓴 날만). 접힌 `<details>` 안이라 workspace별 합계를 밀어내지 않는다.
 * 키보드·화면 읽기 도구 사용자는 차트 대신 이 표를 쓴다.
 */
export function UsageDailyTable({ days }: UsageDailyTableProps): ReactElement {
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>날짜별 값 보기</summary>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">날짜</th>
            <th scope="col" className={styles.number}>
              사용 시간
            </th>
            <th scope="col" className={styles.number}>
              금액
            </th>
          </tr>
        </thead>
        <tbody>
          {daysWithUsage(days).map((day) => (
            <tr key={day.date}>
              <td>{formatDayLabel(day.date)}</td>
              <td className={styles.number}>{formatDuration(day.usageMs)}</td>
              <td className={styles.number}>{formatAmount(day.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

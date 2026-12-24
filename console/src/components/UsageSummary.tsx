import type { ReactElement } from 'react';
import { formatAmount, formatDuration } from '../lib/usageFormat';
import type { UsageAmount } from '../types/usage';
import styles from './UsageSummary.module.css';

export type UsageSummaryProps = {
  total: UsageAmount;
};

/** 월 합계(사용 시간, 금액)와 날짜 기준·반영 지연 안내. 금액은 서버 값을 그대로 보인다. */
export function UsageSummary({ total }: UsageSummaryProps): ReactElement {
  return (
    <section className={styles.summary} aria-labelledby="usage-summary-title">
      <h3 id="usage-summary-title" className={styles.heading}>
        월 합계
      </h3>
      <dl className={styles.values}>
        <div>
          <dt>사용 시간</dt>
          <dd>{formatDuration(total.usageMs)}</dd>
        </div>
        <div>
          <dt>금액</dt>
          <dd className={styles.amount}>{formatAmount(total.amount)}</dd>
        </div>
      </dl>
      <p className={styles.note}>
        날짜는 UTC 기준이에요(한국 시간 오전 9시에 바뀌어요). 최근 사용량은 몇
        분 늦게 반영돼요.
      </p>
    </section>
  );
}

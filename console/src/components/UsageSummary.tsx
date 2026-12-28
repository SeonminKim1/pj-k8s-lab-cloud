import type { ReactElement } from 'react';
import { formatAmount, formatDuration } from '../lib/usageFormat';
import type { UsageAmount } from '../types/usage';
import styles from './UsageSummary.module.css';

/** 차트 카드의 이름이 되는 제목 id. 카드(`section`)가 `aria-labelledby`로 가리킨다. */
export const USAGE_SUMMARY_TITLE_ID = 'usage-summary-title';

export type UsageSummaryProps = {
  total: UsageAmount;
};

/**
 * 차트 카드의 머리(053): 왼쪽 월 합계(사용 시간, 금액), 오른쪽 반영 지연 안내. 금액은 서버 값을 그대로 보인다.
 * 제목 "월 합계"는 화면 읽기에만 둔다(숫자 라벨이 같은 뜻을 보인다).
 */
export function UsageSummary({ total }: UsageSummaryProps): ReactElement {
  return (
    <div className={styles.head}>
      <h3 id={USAGE_SUMMARY_TITLE_ID} className={styles.srOnly}>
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
      <p className={styles.note}>최근 사용량은 몇 분 늦게 반영돼요.</p>
    </div>
  );
}

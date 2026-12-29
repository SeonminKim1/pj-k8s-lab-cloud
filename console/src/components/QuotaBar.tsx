import type { ReactElement } from 'react';
import styles from './QuotaBar.module.css';

export type QuotaBarProps = {
  /** 채운 비율 0~1(`lib/quota.ts`의 `quotaRatio`). 범위를 벗어나면 잘라 그린다. */
  ratio: number;
  /** 한도에 닿았는지. 채움 색이 한도 닿음 색(`--color-limit-bar`)이 된다. */
  reached: boolean;
  /** 두께: `sm` 6px(사이드바), `md` 8px(카드). */
  size?: 'sm' | 'md';
};

/**
 * 쿼터 진행 바. 숫자와 문장이 같은 정보를 글로 주므로 장식이다(`aria-hidden`).
 * 색만으로 구분하지 않는다(닿음은 문장이 함께 바뀐다).
 */
export function QuotaBar({
  ratio,
  reached,
  size = 'md',
}: QuotaBarProps): ReactElement {
  const percent = Math.min(Math.max(ratio, 0), 1) * 100;
  return (
    <span
      className={styles.track}
      data-size={size}
      data-reached={reached}
      aria-hidden="true"
    >
      <span className={styles.fill} style={{ width: `${percent}%` }} />
    </span>
  );
}

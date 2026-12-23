import type { ReactElement } from 'react';
import { formatPricePerHour } from '../lib/workspaceSizeFormat';
import type { PriceCell } from '../types/workspace';
import styles from './PriceText.module.css';

export type PriceTextProps = {
  price: PriceCell;
};

/** 요금 문구(026 SPEC "요금 칸"). 목록 표의 요금 칸과 상세 개요가 함께 쓴다. */
export function PriceText({ price }: PriceTextProps): ReactElement {
  switch (price.kind) {
    case 'none':
      return <span className={styles.muted}>—</span>;
    case 'free':
      return <span className={styles.muted}>과금 없음</span>;
    case 'freeKeepFiles':
      return <span className={styles.muted}>과금 없음 · 파일 보존</span>;
    case 'perHour':
      return <span>{formatPricePerHour(price.price)}</span>;
    case 'perHourPending':
      return (
        <span>
          {formatPricePerHour(price.price)}
          <span className={styles.sub}>준비되면 과금</span>
        </span>
      );
  }
}

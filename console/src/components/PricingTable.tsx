import type { ReactElement } from 'react';
import type { PricingRow } from '../lib/pricing';
import { InfoTip } from './InfoTip';
import { SizeLevel } from './SizeLevel';
import table from './Table.module.css';
import styles from './PricingTable.module.css';

/** "지금 더 실행" 머리 ⓘ의 이름과 풍선 문장(049 SPEC "크기별 요금 표"). */
const MORE_TIP_LABEL = '지금 더 실행 안내';
const MORE_TIP_TEXT =
  '지금 남은 동시 실행 한도로 이 크기를 몇 개 더 실행할 수 있는지예요.';

export type PricingTableProps = {
  rows: readonly PricingRow[];
};

/** 크기별 요금 표(049 SPEC "크기별 요금 표"). 글자는 lib(`pricingView`)이 만든 그대로 그린다. */
export function PricingTable({ rows }: PricingTableProps): ReactElement {
  return (
    // 좁은 화면에서 키보드로도 가로 스크롤할 수 있게 영역이 초점을 받는다(026 표 공통).
    <div
      className={table.scroll}
      role="region"
      aria-label="크기별 요금 표"
      tabIndex={0}
    >
      <table className={`${table.table} ${styles.pricing}`}>
        <caption className={table.caption}>크기별 요금</caption>
        <thead>
          <tr>
            <th scope="col">크기</th>
            <th scope="col" className={styles.right}>
              CPU
            </th>
            <th scope="col" className={styles.right}>
              메모리
            </th>
            <th scope="col" className={styles.right}>
              디스크
            </th>
            <th scope="col" className={styles.right}>
              시간당 요금
            </th>
            <th scope="col" className={styles.right}>
              <span className={styles.headWithTip}>
                지금 더 실행{' '}
                <InfoTip label={MORE_TIP_LABEL} text={MORE_TIP_TEXT} />
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.size}>
              <th scope="row" className={styles.size}>
                <span className={styles.sizeLine}>
                  {row.level !== null && <SizeLevel level={row.level} />}
                  {row.size}
                </span>
              </th>
              <td className={`${table.number} ${styles.right}`}>{row.cpu}</td>
              <td className={`${table.number} ${styles.right}`}>
                {row.memory}
              </td>
              <td className={`${table.number} ${styles.right}`}>
                {row.storage}
              </td>
              <td className={`${table.number} ${styles.right}`}>
                {row.pricePerHour}
              </td>
              <td className={`${table.number} ${styles.right}`}>{row.more}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

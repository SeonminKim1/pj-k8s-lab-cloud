import type { ReactElement } from 'react';
import {
  amountShare,
  formatAmount,
  formatDuration,
  formatPeriod,
  formatShare,
} from '../lib/usageFormat';
import type { UsageShare, UsageWorkspace } from '../types/usage';
import table from './Table.module.css';
import { Tooltip } from './Tooltip';
import styles from './UsageWorkspaceTable.module.css';

export type UsageWorkspaceTableProps = {
  /** 서버 순서 그대로. 같은 이름은 기간으로 구분되며 합치지 않는다. */
  workspaces: readonly UsageWorkspace[];
  /** 그 달 금액 합계(`total.amount`). 비중의 분모. */
  total: string;
};

/**
 * workspace별 합계 표(053): 이름, 쓴 기간, 사용 시간, 금액, 비중. 목록 표와 같은 공통 표 모양
 * (행 44px, 이 영역만 가로 스크롤, 첫 열 고정)이고 열 폭은 `<colgroup>`의 비율이다(054).
 */
export function UsageWorkspaceTable({
  workspaces,
  total,
}: UsageWorkspaceTableProps): ReactElement {
  return (
    <section aria-labelledby="usage-workspaces-title">
      <h3 id="usage-workspaces-title" className={styles.heading}>
        workspace별 합계
      </h3>
      {/* 좁은 화면에서 키보드로도 가로 스크롤할 수 있게 영역이 초점을 받는다. */}
      <div
        className={table.scroll}
        role="region"
        aria-label="workspace별 합계 표"
        tabIndex={0}
      >
        <table className={`${table.table} ${styles.fixed}`}>
          <colgroup>
            <col className={styles.colName} />
            <col className={styles.colPeriod} />
            <col className={styles.colDuration} />
            <col className={styles.colAmount} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={table.sticky}>
                이름
              </th>
              <th scope="col">기간</th>
              <th scope="col" className={styles.right}>
                사용 시간
              </th>
              <th scope="col" className={styles.right}>
                금액
              </th>
              <th scope="col">비중</th>
            </tr>
          </thead>
          <tbody>
            {workspaces.map((workspace, index) => (
              // 같은 이름·같은 기간이 둘일 수 있고(같은 날 지우고 다시 만듦) 순서는 응답마다 고정이다.
              <tr key={index}>
                <td className={`${table.sticky} ${styles.name}`}>
                  <Tooltip text={workspace.name} onlyWhenTruncated>
                    <span className={styles.ellipsis}>{workspace.name}</span>
                  </Tooltip>
                </td>
                <td>{formatPeriod(workspace.firstDate, workspace.lastDate)}</td>
                <td className={`${table.number} ${styles.right}`}>
                  {formatDuration(workspace.usageMs)}
                </td>
                <td className={`${table.number} ${styles.right}`}>
                  {formatAmount(workspace.amount)}
                </td>
                <td className={table.number}>
                  <ShareCell
                    share={amountShare({ amount: workspace.amount, total })}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** 막대 채움 폭. "1% 미만"은 보이도록 2px, 합계 0원은 막대를 그리지 않는다. */
function barWidth(share: UsageShare): string | null {
  switch (share.kind) {
    case 'none':
      return null;
    case 'zero':
      return '0';
    case 'under':
      return '2px';
    case 'percent':
      return `${share.percent}%`;
  }
}

/** 비중 칸: 장식 막대(`aria-hidden`) + 읽히는 % 글자. */
function ShareCell({ share }: { share: UsageShare }): ReactElement {
  const width = barWidth(share);
  return (
    <span className={styles.share}>
      {width !== null && (
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.fill} style={{ width }} />
        </span>
      )}
      <span className={styles.shareText}>{formatShare(share)}</span>
    </span>
  );
}

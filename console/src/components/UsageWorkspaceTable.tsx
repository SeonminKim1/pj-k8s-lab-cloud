import type { ReactElement } from 'react';
import { formatAmount, formatDuration, formatPeriod } from '../lib/usageFormat';
import type { UsageWorkspace } from '../types/usage';
import styles from './UsageTable.module.css';

export type UsageWorkspaceTableProps = {
  /** 서버 순서 그대로. 같은 이름은 기간으로 구분되며 합치지 않는다. */
  workspaces: readonly UsageWorkspace[];
};

/** workspace별 합계 표: 이름, 쓴 기간, 사용 시간, 금액. */
export function UsageWorkspaceTable({
  workspaces,
}: UsageWorkspaceTableProps): ReactElement {
  return (
    <section aria-labelledby="usage-workspaces-title">
      <h3 id="usage-workspaces-title" className={styles.heading}>
        workspace별 합계
      </h3>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">이름</th>
            <th scope="col">기간</th>
            <th scope="col" className={styles.number}>
              사용 시간
            </th>
            <th scope="col" className={styles.number}>
              금액
            </th>
          </tr>
        </thead>
        <tbody>
          {workspaces.map((workspace, index) => (
            // 같은 이름·같은 기간이 둘일 수 있고(같은 날 지우고 다시 만듦) 순서는 응답마다 고정이다.
            <tr key={index}>
              <td className={styles.name}>{workspace.name}</td>
              <td className={styles.period}>
                {formatPeriod(workspace.firstDate, workspace.lastDate)}
              </td>
              <td className={styles.number}>
                {formatDuration(workspace.usageMs)}
              </td>
              <td className={styles.number}>
                {formatAmount(workspace.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

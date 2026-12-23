import { memo, useCallback, type ReactElement } from 'react';
import { formatPricePerHour } from '../lib/workspaceSizeFormat';
import type { DisplayStatus, PriceCell, RowActions } from '../types/workspace';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import { Button } from './Button';
import { StatusBadge } from './StatusBadge';
import table from './Table.module.css';
import styles from './WorkspaceTable.module.css';

/** 표의 행 하나. 값은 화면이 lib로 정해 넘긴다(표시 전용). */
export type WorkspaceTableRow = {
  name: string;
  size: string;
  status: DisplayStatus;
  /** 실패 사유 문구. 실패가 아니면 null. */
  failureText: string | null;
  /** 만든 시각(이미 보일 형식으로). */
  createdAtText: string;
  price: PriceCell;
  actions: RowActions;
};

export type WorkspaceTableProps = {
  rows: readonly WorkspaceTableRow[];
  onOpen: (name: string) => void;
  onStart: (name: string) => void;
  onStop: (name: string) => void;
  /** 메뉴의 삭제: 화면이 삭제 모달을 연다. */
  onDeleteRequest: (name: string) => void;
  /**
   * 행의 이름 칸(초점 대상)과 `⋯` 버튼 요소를 화면에 알린다(SPEC "초점"). 행이 사라지면 null.
   * 화면은 두 함수를 고정해서(useCallback) 넘긴다. 바뀌면 그 렌더에서 null 뒤 요소가 다시 온다.
   */
  registerName: (name: string, element: HTMLElement | null) => void;
  registerMenu: (name: string, element: HTMLButtonElement | null) => void;
};

/** 요금 칸(SPEC "요금 칸"). */
function PriceText({ price }: { price: PriceCell }): ReactElement {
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

type WorkspaceTableRowViewProps = Omit<WorkspaceTableProps, 'rows'> & {
  row: WorkspaceTableRow;
};

/**
 * 표의 행 하나. ref 콜백을 이름별로 고정해 폴링으로 다시 그려도 null을 올리지 않는다
 * (null은 행이 사라질 때만 온다).
 */
const WorkspaceTableRowView = memo(function WorkspaceTableRowView({
  row,
  onOpen,
  onStart,
  onStop,
  onDeleteRequest,
  registerName,
  registerMenu,
}: WorkspaceTableRowViewProps): ReactElement {
  const { name, actions } = row;
  const nameRef = useCallback(
    (element: HTMLElement | null) => registerName(name, element),
    [name, registerName],
  );
  const menuRef = useCallback(
    (element: HTMLButtonElement | null) => registerMenu(name, element),
    [name, registerMenu],
  );
  const primary = actions.primary;
  const menuItems: ActionMenuItem[] = actions.menu.map((item) =>
    item.action === 'stop'
      ? {
          key: 'stop',
          label: '중지',
          ariaLabel: `${name} 중지`,
          disabled: item.availability !== 'enabled',
          onSelect: () => onStop(name),
        }
      : {
          key: 'delete',
          label: '삭제',
          ariaLabel: `${name} 삭제`,
          disabled: item.availability !== 'enabled',
          danger: true,
          onSelect: () => onDeleteRequest(name),
        },
  );
  return (
    <tr>
      <th scope="row" className={table.sticky}>
        <span className={table.stickyContent}>
          <span ref={nameRef} tabIndex={-1} className={styles.name}>
            {name}
          </span>
          {row.failureText !== null && (
            <span className={styles.failure}>{row.failureText}</span>
          )}
        </span>
      </th>
      <td>
        <StatusBadge status={row.status} />
      </td>
      <td>{row.size}</td>
      <td className={table.number}>
        <PriceText price={row.price} />
      </td>
      <td className={table.number}>{row.createdAtText}</td>
      <td>
        <div className={styles.actions}>
          {primary.action === 'open' ? (
            <Button
              variant="primary"
              size="sm"
              aria-label={`${name} 열기, 새 탭`}
              disabled={primary.availability !== 'enabled'}
              onClick={() => onOpen(name)}
            >
              열기
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              aria-label={`${name} 시작`}
              disabled={primary.availability !== 'enabled'}
              onClick={() => onStart(name)}
            >
              시작
            </Button>
          )}
          <ActionMenu
            label={`${name} 동작 더 보기`}
            items={menuItems}
            buttonRef={menuRef}
          />
        </div>
      </td>
    </tr>
  );
});

/**
 * workspace 표(SPEC "표시 데이터", "동작 배치"). 표시 전용이고 누르면 콜백으로 올린다.
 * 좁은 화면에서는 표 영역만 가로로 스크롤하고 이름 열은 왼쪽에 고정한다.
 */
export function WorkspaceTable({
  rows,
  onOpen,
  onStart,
  onStop,
  onDeleteRequest,
  registerName,
  registerMenu,
}: WorkspaceTableProps): ReactElement {
  return (
    // 좁은 화면에서 키보드로도 가로 스크롤할 수 있게 영역이 초점을 받는다.
    <div
      className={table.scroll}
      role="region"
      aria-label="workspace 목록 표"
      tabIndex={0}
    >
      <table className={table.table}>
        <caption className={table.caption}>workspace 목록</caption>
        <thead>
          <tr>
            <th scope="col" className={table.sticky}>
              이름
            </th>
            <th scope="col">상태</th>
            <th scope="col">크기</th>
            <th scope="col">요금</th>
            <th scope="col">만든 시각</th>
            <th scope="col">동작</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <WorkspaceTableRowView
              key={row.name}
              row={row}
              onOpen={onOpen}
              onStart={onStart}
              onStop={onStop}
              onDeleteRequest={onDeleteRequest}
              registerName={registerName}
              registerMenu={registerMenu}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

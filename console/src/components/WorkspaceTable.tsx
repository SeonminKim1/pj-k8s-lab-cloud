import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactElement,
} from 'react';
import { Link } from 'react-router';
import { workspaceDetailPath } from '../lib/workspaceDetail';
import type { WorkspaceTableRow } from '../types/workspace';
import { PriceText } from './PriceText';
import { SizeTag } from './SizeTag';
import { StatusBadge } from './StatusBadge';
import { WorkspaceActions } from './WorkspaceActions';
import table from './Table.module.css';
import styles from './WorkspaceTable.module.css';

/** 유휴 자동 중지 안내(036 SPEC "문구와 자리"). 유휴 시간은 바뀔 수 있어 적지 않는다. */
const IDLE_STOP_TEXT = '오래 쓰지 않아 자동으로 중지했어요.';

export type WorkspaceTableProps = {
  rows: readonly WorkspaceTableRow[];
  onOpen: (name: string) => void;
  onStart: (name: string) => void;
  onStop: (name: string) => void;
  /** 메뉴의 삭제: 화면이 삭제 모달을 연다. */
  onDeleteRequest: (name: string) => void;
  /**
   * 행의 이름 링크(초점 대상)와 `⋯` 버튼 요소를 화면에 알린다(SPEC "초점"). 행이 사라지면 null.
   * 화면은 두 함수를 고정해서(useCallback) 넘긴다. 바뀌면 그 렌더에서 null 뒤 요소가 다시 온다.
   */
  registerName: (name: string, element: HTMLElement | null) => void;
  registerMenu: (name: string, element: HTMLButtonElement | null) => void;
};

type WorkspaceTableRowViewProps = Omit<WorkspaceTableProps, 'rows'> & {
  row: WorkspaceTableRow;
};

/**
 * 표의 행 하나. 이름 링크·`⋯` 버튼 등록을 이름별로 고정해 폴링으로 다시 그려도 null을 올리지 않는다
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
  // `Link`는 받은 ref를 렌더마다 새로 합쳐 콜백 ref면 매번 null이 온다. ref 객체로 받고 마운트·이름 변경 때만 알린다.
  const nameRef = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    registerName(name, nameRef.current);
    return () => registerName(name, null);
  }, [name, registerName]);
  const menuRef = useCallback(
    (element: HTMLButtonElement | null) => registerMenu(name, element),
    [name, registerMenu],
  );
  return (
    // 초점 규칙(화면 hook)이 초점이 든 행을 이 값으로 찾는다.
    <tr data-row-name={name}>
      <th scope="row" className={table.sticky}>
        <span className={table.stickyContent}>
          <Link
            ref={nameRef}
            to={workspaceDetailPath(name)}
            className={styles.name}
          >
            {name}
          </Link>
          {row.failureText !== null && (
            <span className={styles.failure}>{row.failureText}</span>
          )}
          {row.idleStopped && (
            <span className={styles.idle}>{IDLE_STOP_TEXT}</span>
          )}
        </span>
      </th>
      <td>
        <StatusBadge status={row.status} />
      </td>
      <td>
        <SizeTag size={row.size} />
      </td>
      <td className={table.number}>
        <PriceText price={row.price} />
      </td>
      <td className={table.number}>{row.createdAtText}</td>
      <td>
        <WorkspaceActions
          name={name}
          actions={actions}
          onOpen={onOpen}
          onStart={onStart}
          onStop={onStop}
          onDeleteRequest={onDeleteRequest}
          menuButtonRef={menuRef}
        />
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

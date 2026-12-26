import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { workspaceDetailPath } from '../lib/workspaceDetail';
import type {
  MonthUsageCellView,
  SizeCellView,
  TableStatusHint,
  WorkspaceSort,
  WorkspaceSortColumn,
  WorkspaceTableRow,
} from '../types/workspace';
import { InfoTip } from './InfoTip';
import { SizeLevel } from './SizeLevel';
import { StatusBadge } from './StatusBadge';
import { Tooltip } from './Tooltip';
import { WorkspaceActions } from './WorkspaceActions';
import jupyterLogoUrl from '../assets/jupyter-logomark.svg';
import table from './Table.module.css';
import styles from './WorkspaceTable.module.css';

/** 유휴 자동 중지의 짧은 사유와 풍선 문장(036 SPEC "문구와 자리", 038). 유휴 시간은 바뀔 수 있어 적지 않는다. */
const IDLE_STOP_SHORT = '자동 중지';
const IDLE_STOP_TEXT = '오래 쓰지 않아 자동으로 중지했어요.';

/** "{M}월 사용" 머리 ⓘ의 이름과 풍선 문장(042 SPEC "열 머리"). 집계 주기(운영 설정)는 적지 않는다. */
const USAGE_TIP_LABEL = '이번 달 사용 안내';
const USAGE_TIP_TEXT = '이번 달 사용 시간과 금액이에요. 몇 분 늦게 반영돼요.';

/** 크기 칸: 단계 막대(장식) + 이름, 아래 줄에 사양(042 SPEC "크기 칸"). */
function SizeCell({ cell }: { cell: SizeCellView }): ReactElement {
  const { level } = cell;
  return (
    <span className={styles.twoLine}>
      <span className={styles.sizeLine}>
        {level !== null && <SizeLevel level={level} />}
        <span className={styles.sizeName}>{cell.name}</span>
      </span>
      {cell.spec !== null && (
        <>
          {' '}
          <span className={styles.sub}>{cell.spec}</span>
        </>
      )}
    </span>
  );
}

/** 이번 달 사용 칸: 금액, 아래 줄에 사용 시간 또는 안내(042 SPEC "이번 달 사용 칸"). */
function MonthUsageCell({ cell }: { cell: MonthUsageCellView }): ReactElement {
  return (
    <span className={styles.twoLineEnd}>
      <span>{cell.amount}</span>
      {cell.detail !== null && (
        <>
          {' '}
          <span className={styles.sub}>{cell.detail}</span>
        </>
      )}
    </span>
  );
}

/**
 * 상태 칸 안내의 짧은 사유·풍선 문장·버튼 이름(038 SPEC "상태 칸", 049 "상태 칸의 사유").
 * 버튼은 짧은 사유 글자다. 이름에 그 글자가 없으면 뒤에 붙인다(보이는 글자가 이름에 들어 있게).
 */
function hintView(
  name: string,
  hint: TableStatusHint,
): { short: string; text: string; label: string } {
  const { short, text, base } =
    hint.kind === 'failure'
      ? { short: hint.short, text: hint.text, base: `${name} 실패 사유` }
      : {
          short: IDLE_STOP_SHORT,
          text: IDLE_STOP_TEXT,
          base: `${name} 자동 중지 안내`,
        };
  return {
    short,
    text,
    label: base.includes(short) ? base : `${base}: ${short}`,
  };
}

export type WorkspaceTableProps = {
  rows: readonly WorkspaceTableRow[];
  /** 지금 정렬(행은 이미 이 순서다). 머리 화살표·`aria-sort`만 그린다. */
  sort: WorkspaceSort;
  /** "{M}월 사용" 열 머리 글자(042). */
  usageColumnLabel: string;
  /** 정렬할 수 있는 열 머리를 누름(040 SPEC "누르기"). */
  onSortChange: (column: WorkspaceSortColumn) => void;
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

type WorkspaceTableRowViewProps = Omit<
  WorkspaceTableProps,
  'rows' | 'sort' | 'usageColumnLabel' | 'onSortChange'
> & {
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
  const { name, actions, hint } = row;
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
  // ⓘ가 초점을 가진 채 사라지면(행은 남음) 이 렌더의 layout effect에서 이름 링크로 옮긴다(038 SPEC "초점").
  // ⓘ의 언마운트 정리가 이 effect보다 먼저 돈다. 행 전체가 사라지면 이 effect가 없어 026 규칙(목록 제목)이 맡는다.
  const hintLostFocusRef = useRef(false);
  const onHintRemovedWithFocus = useCallback(() => {
    hintLostFocusRef.current = true;
  }, []);
  useLayoutEffect(() => {
    if (!hintLostFocusRef.current) return;
    hintLostFocusRef.current = false;
    nameRef.current?.focus({ preventScroll: true });
  });
  const view = hint === null ? null : hintView(name, hint);
  return (
    // 초점 규칙(화면 hook)이 초점이 든 행을 이 값으로 찾는다.
    <tr data-row-name={name}>
      <th scope="row" className={table.sticky}>
        <span className={styles.nameLine}>
          {/* 종류 표시(041 SPEC "이름 칸"). Project Jupyter 공식 로고 마크를 바꾸지 않고 쓴다. 장식이라 읽지 않는다. */}
          {row.logo === 'jupyter' && (
            <img
              src={jupyterLogoUrl}
              alt=""
              width={14}
              height={18}
              className={styles.logo}
            />
          )}
          {/* 한 줄 말줄임, 잘렸을 때만 전체 이름 툴팁(049 SPEC "이름 칸"). 화면 읽기는 링크 이름으로 읽는다. */}
          <Tooltip text={name} onlyWhenTruncated>
            <Link
              ref={nameRef}
              to={workspaceDetailPath(name)}
              className={styles.name}
            >
              {name}
            </Link>
          </Tooltip>
        </span>
      </th>
      <td className={styles.center}>
        {/* 배지 한 줄, 그 아래 안내 한 줄(041 SPEC "상태 칸"). 사이의 공백은 글자로 이어 읽을 때 두 말을 띄운다. */}
        <span className={styles.status}>
          <StatusBadge status={row.status} />
          {view !== null && (
            <>
              {' '}
              {/* 짧은 사유 글자 자체가 설명을 여는 버튼이다(049 SPEC "상태 칸의 사유"). */}
              <InfoTip
                label={view.label}
                text={view.text}
                textTrigger={{
                  text: view.short,
                  className:
                    hint?.kind === 'failure'
                      ? styles.reasonFailure
                      : styles.reason,
                }}
                onRemovedWithFocus={onHintRemovedWithFocus}
              />
            </>
          )}
        </span>
      </td>
      <td>
        <SizeCell cell={row.size} />
      </td>
      <td className={`${table.number} ${styles.right}`}>
        <MonthUsageCell cell={row.monthUsage} />
      </td>
      <td className={table.number}>
        {/*
         * 상대 시각, 마우스·키보드 초점에 바로 뜨는 정확한 한국 시각 툴팁(049 SPEC "만든 시각 칸").
         * 툴팁은 보이기만 하고, 화면 읽기에는 늘 두는 숨긴 글자로 정확한 시각을 준다.
         */}
        <Tooltip text={row.createdAt.exact}>
          <time
            dateTime={row.createdAt.iso}
            tabIndex={0}
            className={styles.time}
          >
            {row.createdAt.relative}
            <span className={styles.srOnly}>, {row.createdAt.exact}</span>
          </time>
        </Tooltip>
      </td>
      <td className={styles.center}>
        <WorkspaceActions
          align="center"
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

/** 화살표 모양: 오름 ↑, 내림 ↓, 정렬되지 않음 ↕. */
const SORT_ARROW_PATHS = {
  asc: 'M6 10V2M3 5l3-3 3 3',
  desc: 'M6 2v8M3 7l3 3 3-3',
  none: 'M3 4.5l3-3 3 3M3 7.5l3 3 3-3',
} as const;

type SortHeaderProps = {
  column: WorkspaceSortColumn;
  label: string;
  sort: WorkspaceSort;
  onSortChange: (column: WorkspaceSortColumn) => void;
  className?: string;
  /** 정렬 버튼 뒤에 둘 것(예: ⓘ). 버튼 바깥이라 머리의 이름에 함께 읽힌다. */
  extra?: ReactNode;
};

/**
 * 정렬할 수 있는 열 머리(040 SPEC "표 머리"). 버튼은 글자와 화살표만 감싸고, 정렬된 열의 `th`에만 `aria-sort`를 둔다.
 * 화살표는 장식이라 읽지 않는다(방향은 `aria-sort`로 알린다).
 */
function SortHeader({
  column,
  label,
  sort,
  onSortChange,
  className,
  extra,
}: SortHeaderProps): ReactElement {
  const direction = sort.column === column ? sort.direction : null;
  return (
    <th
      scope="col"
      className={className}
      aria-sort={
        direction === null
          ? undefined
          : direction === 'asc'
            ? 'ascending'
            : 'descending'
      }
    >
      <button
        type="button"
        className={styles.sortButton}
        onClick={() => onSortChange(column)}
      >
        {label}
        <svg
          className={direction === null ? styles.sortIdle : styles.sortActive}
          viewBox="0 0 12 12"
          aria-hidden="true"
          focusable="false"
        >
          <path d={SORT_ARROW_PATHS[direction ?? 'none']} />
        </svg>
      </button>
      {extra !== undefined && <> {extra}</>}
    </th>
  );
}

/**
 * workspace 표(SPEC "표시 데이터", "동작 배치"). 표시 전용이고 누르면 콜백으로 올린다.
 * 좁은 화면에서는 표 영역만 가로로 스크롤하고 이름 열은 왼쪽에 고정한다.
 */
export function WorkspaceTable({
  rows,
  sort,
  usageColumnLabel,
  onSortChange,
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
      <table className={`${table.table} ${styles.fixed}`}>
        <caption className={table.caption}>workspace 목록</caption>
        {/* 열 폭 고정(049, 050). 모든 열에 폭이 있고 남는 폭은 비율로 나눈다. */}
        <colgroup>
          <col className={styles.colName} />
          <col className={styles.colStatus} />
          <col className={styles.colSize} />
          <col className={styles.colUsage} />
          <col className={styles.colCreated} />
          <col className={styles.colActions} />
        </colgroup>
        <thead>
          <tr>
            <SortHeader
              column="name"
              label="이름"
              sort={sort}
              onSortChange={onSortChange}
              className={table.sticky}
            />
            <SortHeader
              column="status"
              label="상태"
              sort={sort}
              onSortChange={onSortChange}
              className={styles.center}
            />
            <th scope="col">크기</th>
            <SortHeader
              column="usage"
              label={usageColumnLabel}
              sort={sort}
              onSortChange={onSortChange}
              className={styles.right}
              extra={<InfoTip label={USAGE_TIP_LABEL} text={USAGE_TIP_TEXT} />}
            />
            <SortHeader
              column="created"
              label="만든 시각"
              sort={sort}
              onSortChange={onSortChange}
            />
            <th scope="col" className={styles.center}>
              동작
            </th>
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

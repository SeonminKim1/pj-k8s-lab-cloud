import { useId, type ReactElement, type RefObject } from 'react';
import {
  parseStatusFilter,
  QUERY_MAX_LENGTH,
  STATUS_FILTER_VALUES,
} from '../lib/workspaceTable';
import type { WorkspaceStatusFilter } from '../types/workspace';
import styles from './WorkspaceFilterBar.module.css';

export type WorkspaceFilterBarProps = {
  query: string;
  status: WorkspaceStatusFilter;
  onQueryChange: (query: string) => void;
  onStatusChange: (status: WorkspaceStatusFilter) => void;
  /** 전체 항목 수와 조건에 맞는 수. `showCount`일 때만 "N개 중 M개"를 보인다. */
  total: number;
  shown: number;
  showCount: boolean;
  /** "조건 지우기" 뒤 초점 대상. */
  searchInputRef: RefObject<HTMLInputElement | null>;
};

/** 상태 필터 선택지의 글자. 값과 순서는 lib(`STATUS_FILTER_VALUES`)가 정한다. */
const STATUS_LABELS: Record<WorkspaceStatusFilter, string> = {
  all: '전체',
  running: '실행 중',
  pending: '준비 중',
  stopped: '중지',
  failed: '실패',
  deleting: '삭제 중',
};

const STATUS_OPTIONS: readonly WorkspaceStatusFilter[] = [
  'all',
  ...STATUS_FILTER_VALUES,
];

/**
 * 목록 위 검색칸과 상태 필터(표시 전용). 값은 받은 그대로 그리고 바꾸면 콜백으로 올린다.
 * "N개 중 M개"는 live region이 아니다(폴링으로 개수가 바뀔 때마다 읽히지 않게, SPEC "반응형·접근성").
 */
export function WorkspaceFilterBar({
  query,
  status,
  onQueryChange,
  onStatusChange,
  total,
  shown,
  showCount,
  searchInputRef,
}: WorkspaceFilterBarProps): ReactElement {
  const searchId = useId();
  const statusId = useId();
  return (
    <div className={styles.bar}>
      <label className={styles.hiddenLabel} htmlFor={searchId}>
        이름으로 검색
      </label>
      <input
        ref={searchInputRef}
        id={searchId}
        className={styles.search}
        type="search"
        placeholder="이름으로 검색"
        value={query}
        maxLength={QUERY_MAX_LENGTH}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <label className={styles.hiddenLabel} htmlFor={statusId}>
        상태
      </label>
      <span className={styles.selectBox}>
        <select
          id={statusId}
          className={styles.select}
          value={status}
          onChange={(event) => {
            // `all`은 URL 값이 아니라(쿼리에서 뺀다) parseStatusFilter가 받지 않는다.
            const raw = event.target.value;
            const value = raw === 'all' ? 'all' : parseStatusFilter(raw);
            if (value !== null) onStatusChange(value);
          }}
        >
          {STATUS_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABELS[value]}
            </option>
          ))}
        </select>
        {/* 기본 모양을 끈 select의 화살표. 누르기는 select로 통과한다(CSS). */}
        <svg
          className={styles.chevron}
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </span>
      {showCount && (
        <p className={styles.count}>
          {total}개 중 {shown}개
        </p>
      )}
    </div>
  );
}

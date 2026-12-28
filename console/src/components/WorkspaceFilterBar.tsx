import {
  useId,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  parseStatusFilter,
  QUERY_MAX_LENGTH,
  STATUS_FILTER_VALUES,
} from '../lib/workspaceTable';
import type { WorkspaceStatusFilter } from '../types/workspace';
import { Button } from './Button';
import styles from './WorkspaceFilterBar.module.css';

export type WorkspaceFilterBarProps = {
  query: string;
  status: WorkspaceStatusFilter;
  onQueryChange: (query: string) => void;
  onStatusChange: (status: WorkspaceStatusFilter) => void;
  /** 고른 크기(null = 모든 크기). */
  size: string | null;
  /** "모든 크기" 뒤의 크기 이름(순서는 lib `sizeFilterOptions`가 정한다). */
  sizeOptions: readonly string[];
  onSizeChange: (size: string | null) => void;
  /**
   * 전체 항목 수와 조건에 맞는 수. `showCount`(조건이 걸림)일 때만 "N개 중 M개"와 "조건 지우기"를 보인다.
   */
  total: number;
  shown: number;
  showCount: boolean;
  /** "조건 지우기": 검색·상태·크기를 기본값으로(초점은 화면이 검색칸으로 옮긴다). */
  onClear: () => void;
  /** 검색칸 요소(조건 지우기 뒤 초점 대상). */
  searchInputRef: RefObject<HTMLInputElement | null>;
  /** 줄 오른쪽 끝에 붙일 것(새로 고침 표시, 049). 좁은 화면에서는 마지막 줄 오른쪽이다. */
  trailing?: ReactNode;
};

/** "모든 크기" 선택지의 값. 크기 이름은 빈 문자열일 수 없다. */
const ALL_SIZES = '';

type FilterSelectProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
};

/** 기본 모양을 끈 select + 화살표(037 SPEC "상태 필터"). 라벨은 화면 읽기용으로만 둔다. */
function FilterSelect({
  label,
  value,
  onChange,
  children,
}: FilterSelectProps): ReactElement {
  const id = useId();
  return (
    <>
      <label className={styles.hiddenLabel} htmlFor={id}>
        {label}
      </label>
      <span className={styles.selectBox}>
        <select
          id={id}
          className={styles.select}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        >
          {children}
        </select>
        {/* 누르기는 select로 통과한다(CSS). */}
        <svg
          className={styles.chevron}
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </span>
    </>
  );
}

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
 * 목록 위 검색칸·상태 필터·크기 필터와 "조건 지우기"(표시 전용). 값은 받은 그대로 그리고 바꾸면 콜백으로 올린다.
 * "N개 중 M개"는 live region이 아니다(폴링으로 개수가 바뀔 때마다 읽히지 않게, SPEC "반응형·접근성").
 */
export function WorkspaceFilterBar({
  query,
  status,
  onQueryChange,
  onStatusChange,
  size,
  sizeOptions,
  onSizeChange,
  total,
  shown,
  showCount,
  onClear,
  searchInputRef,
  trailing,
}: WorkspaceFilterBarProps): ReactElement {
  const searchId = useId();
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
      <FilterSelect
        label="상태"
        value={status}
        onChange={(raw) => {
          // `all`은 URL 값이 아니라(쿼리에서 뺀다) parseStatusFilter가 받지 않는다.
          const value = raw === 'all' ? 'all' : parseStatusFilter(raw);
          if (value !== null) onStatusChange(value);
        }}
      >
        {STATUS_OPTIONS.map((value) => (
          <option key={value} value={value}>
            {STATUS_LABELS[value]}
          </option>
        ))}
      </FilterSelect>
      <FilterSelect
        label="인스턴스 유형"
        value={size ?? ALL_SIZES}
        onChange={(raw) => onSizeChange(raw === ALL_SIZES ? null : raw)}
      >
        <option value={ALL_SIZES}>모든 인스턴스 유형</option>
        {sizeOptions.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </FilterSelect>
      {showCount && (
        <>
          <p className={styles.count}>
            {total}개 중 {shown}개
          </p>
          <Button variant="ghost" size="sm" onClick={onClear}>
            조건 지우기
          </Button>
        </>
      )}
      {trailing !== undefined && (
        <div className={styles.trailing}>{trailing}</div>
      )}
    </div>
  );
}

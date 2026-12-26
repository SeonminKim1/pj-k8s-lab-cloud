import type { KeyboardEventHandler, ReactElement, Ref } from 'react';
import { Link, NavLink } from 'react-router';
import type { WorkspacePollingState } from '../lib/workspacePollingReducer';
import { quotaCards, type QuotaKind } from '../lib/quota';
import { summaryRunningParts } from '../lib/workspaceSummary';
import type { Quota, QuotaState } from '../types/quota';
import type { WorkspaceSummary } from '../types/workspace';
import styles from './AppSidebar.module.css';
import { Button } from './Button';
import { QuotaBar } from './QuotaBar';

export type AppSidebarProps = {
  id: string;
  /** 좁은 화면에서 펼쳐졌는지. 768px 이상에서는 늘 보인다(CSS). */
  open: boolean;
  /** 목록 폴링의 처음 불러오기 상태. */
  load: WorkspacePollingState['load'];
  /** 목록 요약. `load`가 `ready`일 때만 그린다. */
  summary: WorkspaceSummary;
  /** 레이아웃의 쿼터. `ready`면 Workspace·CPU·메모리 세 줄을 "사용량 / 한도"와 진행 바로 그린다(029, 049). */
  quota: QuotaState;
  /** "실행 현황" 제목(요약 "다시 시도" 뒤 초점 대상). */
  summaryTitleRef?: Ref<HTMLHeadingElement>;
  onRetrySummary: () => void;
  /** 사이드바 안에서 누른 키(좁은 화면의 Esc 닫기). */
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  /**
   * "Workspace" 메뉴의 지금 화면 표시. 목록이면 `page`, 상세면 `true`(그 메뉴 아래 화면), 아니면 null.
   * `NavLink`의 `end`로는 `/`와 `/workspaces/*`를 함께 표시할 수 없어 화면이 정해 준다(027 PLAN).
   */
  workspaceMenuCurrent: 'page' | 'true' | null;
};

/** 지금 화면의 메뉴는 배경과 굵기로도 구분한다(색만으로 구분하지 않는다). */
function linkClass({ isActive }: { isActive: boolean }): string {
  return isActive ? `${styles.link} ${styles.active}` : styles.link;
}

function MonitorIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  );
}

function ChartIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  );
}

function TagIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 12V4h8l10 10-8 8L3 12Z" />
      <circle cx="7.5" cy="8.5" r="1.5" />
    </svg>
  );
}

/** 사이드바 폭에 맞춘 짧은 라벨(049 SPEC "사이드바 실행 현황"). 값은 사용량 화면과 같은 `quotaCards`다. */
const QUOTA_LINE_LABELS: Record<QuotaKind, string> = {
  workspaces: 'Workspace',
  cpu: 'CPU',
  memory: '메모리',
};

/** 한 줄의 글자. `limit`·`ratio`가 null이면 한도를 모른다(큰 숫자만, 막대 없음). */
type QuotaLineView = {
  label: string;
  used: string;
  limit: string | null;
  ratio: number | null;
  reached: boolean;
};

/** 쿼터를 받았을 때의 세 줄. Workspace 한도는 지금처럼 숫자만("9 / 10") 둔다. */
function quotaLines(quota: Quota): QuotaLineView[] {
  return quotaCards(quota).map(({ kind, view }) => ({
    label: QUOTA_LINE_LABELS[kind],
    used: view.used,
    limit: kind === 'workspaces' ? String(quota.workspaces.limit) : view.limit,
    ratio: view.ratio,
    reached: view.reached,
  }));
}

/**
 * 쿼터 줄(043 SPEC "사이드바 요약 카드", 049에서 셋으로): 왼쪽 라벨, 오른쪽 큰 숫자와 "/ 한도", 아래 작은 막대.
 * 화면 읽기에는 "CPU 0.5 / 2 vCPU"로 읽힌다. 한도에 닿으면 숫자·"/ 한도"·막대가 주의색이다(라벨은 그대로).
 */
function QuotaLine({ line }: { line: QuotaLineView }): ReactElement {
  return (
    <div className={styles.count}>
      <p className={styles.countText} data-reached={line.reached}>
        <span className={styles.countLabel}>{line.label}</span>{' '}
        <span>
          <span className={styles.countUsed}>{line.used}</span>
          {line.limit !== null && (
            <>
              {' '}
              <span className={styles.countRest}>/ {line.limit}</span>
            </>
          )}
        </span>
      </p>
      {line.ratio !== null && (
        <QuotaBar ratio={line.ratio} reached={line.reached} size="sm" />
      )}
    </div>
  );
}

/**
 * 사이드바: 메뉴, 실행 현황 요약 카드(025 SPEC "구성", "사이드바 요약 패널". 순서·모양은 043: 제목 → 개수 줄 → 실행 줄). 계정은 상단바 계정 메뉴(037).
 * 메뉴의 개수는 요약 패널과 같은 값이라 화면 읽기에서는 숨긴다(링크 이름은 "Workspace").
 * 요약은 `role="status"`가 아니다(폴링마다 읽지 않게).
 */
export function AppSidebar({
  id,
  open,
  load,
  summary,
  quota,
  summaryTitleRef,
  onRetrySummary,
  onKeyDown,
  workspaceMenuCurrent,
}: AppSidebarProps): ReactElement {
  const ready = load === 'ready';
  return (
    <aside
      id={id}
      aria-label="사이드바"
      className={styles.sidebar}
      data-open={open}
      onKeyDown={onKeyDown}
    >
      <nav aria-label="메뉴" className={styles.menu}>
        <p className={styles.group} id={`${id}-practice`}>
          실습 환경
        </p>
        <ul className={styles.list} aria-labelledby={`${id}-practice`}>
          <li>
            <Link
              to="/"
              className={linkClass({ isActive: workspaceMenuCurrent !== null })}
              aria-current={workspaceMenuCurrent ?? undefined}
            >
              <MonitorIcon />
              Workspace
            </Link>
          </li>
        </ul>
        <p className={styles.group} id={`${id}-manage`}>
          관리
        </p>
        <ul className={styles.list} aria-labelledby={`${id}-manage`}>
          <li>
            <NavLink to="/usage" className={linkClass}>
              <ChartIcon />
              사용량
            </NavLink>
          </li>
          <li>
            <NavLink to="/pricing" className={linkClass}>
              <TagIcon />
              요금
            </NavLink>
          </li>
        </ul>
      </nav>

      <div className={styles.bottom}>
        <section className={styles.summary} aria-labelledby={`${id}-summary`}>
          <h2
            id={`${id}-summary`}
            ref={summaryTitleRef}
            tabIndex={-1}
            className={styles.summaryTitle}
          >
            실행 현황
          </h2>
          {quota.status === 'ready' ? (
            quotaLines(quota.quota).map((line) => (
              <QuotaLine key={line.label} line={line} />
            ))
          ) : ready ? (
            // 쿼터를 모르면 목록으로 센 개수만(한도·막대 없음, CPU·메모리 줄 없음).
            <QuotaLine
              line={{
                label: QUOTA_LINE_LABELS.workspaces,
                used: String(summary.total),
                limit: null,
                ratio: null,
                reached: false,
              }}
            />
          ) : (
            <div className={styles.count} />
          )}
          <p className={styles.running}>
            {ready && (
              <>
                <span
                  className={styles.dot}
                  data-live={summary.running > 0}
                  aria-hidden="true"
                />
                {summaryRunningParts(summary).join(' · ')}
              </>
            )}
            {load === 'failed' && '현황을 불러오지 못했어요'}
          </p>
          {load === 'failed' && (
            <Button
              size="sm"
              onClick={onRetrySummary}
              aria-label="실행 현황 다시 시도"
            >
              다시 시도
            </Button>
          )}
        </section>
      </div>
    </aside>
  );
}

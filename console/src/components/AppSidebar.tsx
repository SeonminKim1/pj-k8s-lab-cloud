import type { KeyboardEventHandler, ReactElement, Ref } from 'react';
import { Link, NavLink } from 'react-router';
import type { CurrentUserState } from '../hooks/useCurrentUser';
import type { WorkspacePollingState } from '../lib/workspacePollingReducer';
import { isQuotaReached, quotaRatio } from '../lib/quota';
import { formatPricePerHour } from '../lib/workspaceSizeFormat';
import type { QuotaState } from '../types/quota';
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
  /** 레이아웃의 쿼터. `ready`면 전체 개수 줄을 "사용량 / 한도"와 진행 바로 그린다(029 SPEC). */
  quota: QuotaState;
  /** "실행 현황" 제목(요약 "다시 시도" 뒤 초점 대상). */
  summaryTitleRef?: Ref<HTMLHeadingElement>;
  onRetrySummary: () => void;
  /** 내 정보 조회 상태(401은 hook이 로그인 화면으로 보내므로 오지 않는다). */
  user: CurrentUserState;
  onRetryUser: () => void;
  onLogout: () => void;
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

function runningText(summary: WorkspaceSummary): string {
  if (summary.running === 0) return '과금 중인 workspace 없음';
  const count = `실행 중 ${summary.running}개`;
  return summary.pricePerHour === null
    ? count
    : `${count} · ${formatPricePerHour(summary.pricePerHour)}`;
}

/** 쿼터를 받았을 때의 전체 개수 줄: 큰 숫자 + "/ 한도 Workspace", 그 아래 진행 바. */
function QuotaLine({
  used,
  limit,
}: {
  used: number;
  limit: number;
}): ReactElement {
  const item = { used, limit };
  const reached = isQuotaReached(item);
  return (
    <div className={styles.quota}>
      <p className={styles.quotaText} data-reached={reached}>
        <span className={styles.quotaUsed}>{used}</span>{' '}
        <span className={styles.quotaRest}>/ {limit} Workspace</span>
      </p>
      <QuotaBar ratio={quotaRatio(item)} reached={reached} size="sm" />
    </div>
  );
}

/**
 * 사이드바: 메뉴, 실행 현황 요약, 계정(SPEC "구성", "사이드바 요약 패널", "사이드바 계정").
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
  user,
  onRetryUser,
  onLogout,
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
              {ready && (
                <span className={styles.count} aria-hidden="true">
                  {summary.total}
                </span>
              )}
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
          <p className={styles.running}>
            {ready && (
              <>
                <span
                  className={styles.dot}
                  data-live={summary.running > 0}
                  aria-hidden="true"
                />
                {runningText(summary)}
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
          {quota.status === 'ready' ? (
            <QuotaLine
              used={quota.quota.workspaces.used}
              limit={quota.quota.workspaces.limit}
            />
          ) : (
            <p className={styles.total}>
              {ready && `Workspace ${summary.total}개`}
            </p>
          )}
          <Link to="/usage" className={styles.usageLink}>
            사용량 보기
          </Link>
        </section>

        <div className={styles.account}>
          <span
            className={styles.email}
            title={user.status === 'ready' ? user.user.email : undefined}
          >
            {user.status === 'ready' && user.user.email}
          </span>
          {user.status === 'error' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onRetryUser}
              aria-label="내 정보 다시 시도"
            >
              다시 시도
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onLogout}>
            로그아웃
          </Button>
        </div>
      </div>
    </aside>
  );
}

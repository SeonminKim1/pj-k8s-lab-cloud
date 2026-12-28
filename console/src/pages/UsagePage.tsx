import { useRef, type ReactElement } from 'react';
import { Button } from '../components/Button';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { QuotaOverview } from '../components/QuotaOverview';
import { UsageDailyChart } from '../components/UsageDailyChart';
import { UsageDailyTable } from '../components/UsageDailyTable';
import { UsageMonthNav } from '../components/UsageMonthNav';
import {
  USAGE_SUMMARY_TITLE_ID,
  UsageSummary,
} from '../components/UsageSummary';
import { UsageWorkspaceTable } from '../components/UsageWorkspaceTable';
import { useUsage } from '../hooks/useUsage';
import { daysWithUsage, hasUsage } from '../lib/usageFormat';
import styles from './UsagePage.module.css';

/**
 * 사용량 화면(`/usage`). 판단은 lib·hook이 하고 여기서는 상태별로 조립한다. 맨 위 "지금 실행 중인 자원"은
 * 레이아웃의 쿼터를 그린다(`useUsage`가 Context에서 읽어 준다). 그 아래 "월 사용량" 영역이 달 이동 줄과
 * 달에 따라 바뀌는 값을 묶는다.
 * recharts를 쓰므로 `App.tsx`가 지연 로딩한다(default export).
 */
export function UsagePage(): ReactElement {
  const {
    view,
    visibleMonth,
    canGoPrev,
    canGoNext,
    nextIsLast,
    goPrev,
    goNext,
    reload,
    quota,
  } = useUsage();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 같은 영역의 제목 "월 사용량"으로 옮겨 탭 순서를 잃지 않게 한다.
  const handleRetry = (): void => {
    // 다른 화면의 제목 초점과 같게 스크롤은 옮기지 않는다(제목은 버튼 바로 위라 이미 보인다).
    titleRef.current?.focus({ preventScroll: true });
    reload();
  };

  return (
    <section className={styles.page} aria-labelledby="usage-title">
      <PageHeader
        breadcrumb={[{ label: '사용량' }]}
        title="사용량"
        titleId="usage-title"
      />

      {/* 쿼터는 달·월 사용량 상태와 무관한 지금 값이다(029 SPEC). 달 이동 줄보다 앞에 둔다(032 SPEC). */}
      <QuotaOverview state={quota.state} onRetry={quota.retry} />

      {/* 달에 따라 바뀌는 것만 이 영역에 둔다. 머리(제목·달 이동 줄)는 세 상태 모두 그린다. */}
      <section className={styles.month} aria-labelledby="usage-month-title">
        <div className={styles.head}>
          <h2
            id="usage-month-title"
            ref={titleRef}
            tabIndex={-1}
            className={styles.title}
          >
            월 사용량
          </h2>
          <UsageMonthNav
            month={visibleMonth}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            nextIsLast={nextIsLast}
            onPrev={goPrev}
            onNext={goNext}
            loading={view.status === 'loading'}
            onReload={reload}
          />
        </div>

        {/* 알림 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
        <NoticeBar
          tone="error"
          message={view.status === 'error' ? view.error.message : null}
        />

        {view.status === 'loading' && (
          <p className={styles.text}>불러오는 중…</p>
        )}

        {view.status === 'error' && (
          <Button
            className={styles.retry}
            onClick={handleRetry}
            aria-label="사용량 다시 시도"
          >
            다시 시도
          </Button>
        )}

        {view.status === 'ready' && (
          <>
            {/* 차트 카드(053): 머리(월 합계) · 차트 · 날짜별 값 보기. 사용량이 없는 달은 차트 자리에 문장. */}
            <section
              className={styles.chartCard}
              aria-labelledby={USAGE_SUMMARY_TITLE_ID}
            >
              <UsageSummary total={view.report.total} />
              {hasUsage(view.report) ? (
                <>
                  <UsageDailyChart days={view.report.days} />
                  <UsageDailyTable days={daysWithUsage(view.report.days)} />
                </>
              ) : (
                <p className={styles.text}>이 달에는 사용량이 없어요.</p>
              )}
            </section>
            {hasUsage(view.report) && (
              <UsageWorkspaceTable
                workspaces={view.report.workspaces}
                total={view.report.total.amount}
              />
            )}
          </>
        )}
      </section>
    </section>
  );
}

export default UsagePage;

import { useRef, type ReactElement } from 'react';
import { Button } from '../components/Button';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { QuotaOverview } from '../components/QuotaOverview';
import { UsageDailyChart } from '../components/UsageDailyChart';
import { UsageDailyTable } from '../components/UsageDailyTable';
import { UsageMonthNav } from '../components/UsageMonthNav';
import { UsageSummary } from '../components/UsageSummary';
import { UsageWorkspaceTable } from '../components/UsageWorkspaceTable';
import { useUsage } from '../hooks/useUsage';
import { daysWithUsage, hasUsage } from '../lib/usageFormat';
import styles from './UsagePage.module.css';

/**
 * 사용량 화면(`/usage`). 판단은 lib·hook이 하고 여기서는 상태별로 조립한다. 맨 위 "지금 쓰는 한도"는
 * 레이아웃의 쿼터를 그린다(`useUsage`가 Context에서 읽어 준다).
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

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 화면 제목으로 옮겨 탭 순서를 잃지 않게 한다.
  const handleRetry = (): void => {
    titleRef.current?.focus();
    reload();
  };

  return (
    <section className={styles.page} aria-labelledby="usage-title">
      <PageHeader
        breadcrumb={[{ label: '사용량' }]}
        title="사용량"
        titleId="usage-title"
        titleRef={titleRef}
        actions={
          <UsageMonthNav
            month={visibleMonth}
            canGoPrev={canGoPrev}
            canGoNext={canGoNext}
            nextIsLast={nextIsLast}
            onPrev={goPrev}
            onNext={goNext}
            onReload={reload}
          />
        }
      />

      {/* 쿼터는 달·월 사용량 상태와 무관한 지금 값이다(029 SPEC). */}
      <QuotaOverview state={quota.state} onRetry={quota.retry} />

      {/* 알림 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
      <NoticeBar
        tone="error"
        message={view.status === 'error' ? view.error.message : null}
      />

      {view.status === 'loading' && <p className={styles.text}>불러오는 중…</p>}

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
          <UsageSummary total={view.report.total} />
          {hasUsage(view.report) ? (
            <>
              <UsageDailyChart days={view.report.days} />
              <UsageDailyTable days={daysWithUsage(view.report.days)} />
              <UsageWorkspaceTable workspaces={view.report.workspaces} />
            </>
          ) : (
            <p className={styles.text}>이 달에는 사용량이 없어요.</p>
          )}
        </>
      )}
    </section>
  );
}

export default UsagePage;

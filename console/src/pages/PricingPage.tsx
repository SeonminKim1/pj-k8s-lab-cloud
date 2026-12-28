import { useRef, type ReactElement } from 'react';
import { Button } from '../components/Button';
import { NoticeBar } from '../components/NoticeBar';
import { PageHeader } from '../components/PageHeader';
import { PricingRules } from '../components/PricingRules';
import { PricingTable } from '../components/PricingTable';
import { usePricing } from '../hooks/usePricing';
import styles from './PricingPage.module.css';

/**
 * 요금 화면(`/pricing`, 049 SPEC "요금 화면"). "크기별 요금" 표 → "과금 방식" 목록.
 * 과금 방식은 표의 상태(불러오는 중·실패)와 상관없이 늘 보인다.
 */
export function PricingPage(): ReactElement {
  const { state, retry } = usePricing();
  const titleRef = useRef<HTMLHeadingElement>(null);

  // 다시 시도를 누르면 버튼이 사라지므로 초점을 같은 영역의 제목으로 옮긴다(사용량 화면과 같다).
  const handleRetry = (): void => {
    titleRef.current?.focus({ preventScroll: true });
    retry();
  };

  return (
    <section className={styles.page} aria-labelledby="pricing-title">
      <PageHeader
        breadcrumb={[{ label: '요금' }]}
        title="요금"
        titleId="pricing-title"
      />

      <section aria-labelledby="pricing-sizes-title">
        <h2
          id="pricing-sizes-title"
          ref={titleRef}
          tabIndex={-1}
          className={styles.title}
        >
          인스턴스 유형별 요금
        </h2>

        {/* 알림 영역은 항상 그려 두고 문구만 바꾼다(NoticeBar 주석). */}
        <NoticeBar
          tone="error"
          message={state.status === 'failed' ? state.error.message : null}
        />

        {state.status === 'loading' && (
          <p className={styles.text}>불러오는 중…</p>
        )}

        {state.status === 'failed' && (
          <Button
            onClick={handleRetry}
            aria-label="인스턴스 유형별 요금 다시 시도"
          >
            다시 시도
          </Button>
        )}

        {state.status === 'ready' && (
          <>
            <PricingTable rows={state.view.rows} />
            {state.view.note !== null && (
              <p className={styles.note}>{state.view.note}</p>
            )}
          </>
        )}
      </section>

      <PricingRules />
    </section>
  );
}

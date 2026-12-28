import { useRef, type ReactElement } from 'react';
import { quotaCards, type QuotaKind } from '../lib/quota';
import type { QuotaState } from '../types/quota';
import { Button } from './Button';
import { QuotaBar } from './QuotaBar';
import styles from './QuotaOverview.module.css';

export type QuotaOverviewProps = {
  state: QuotaState;
  /** "다시 시도"(`failed`일 때만 보인다). 초점은 이 컴포넌트가 영역 제목으로 옮긴다. */
  onRetry: () => void;
};

const CARD_TITLES: Record<QuotaKind, string> = {
  workspaces: 'Workspace',
  cpu: '동시 실행 CPU',
  memory: '동시 실행 메모리',
};

const PLACEHOLDER_TEXT: Record<
  Exclude<QuotaState['status'], 'ready'>,
  string
> = {
  loading: '불러오는 중…',
  notReady: '계정을 준비하고 있어요. 잠시 뒤 자동으로 보여요.',
  failed: '쿼터를 불러오지 못했어요',
};

/**
 * 사용량 화면의 "지금 실행 중인 자원"(029 SPEC, 044에서 제목을 바꾸고 보조 문장을 지움). 값이 있으면 카드 3장, 없으면 상태 문구.
 * 달 이동과 무관한 지금 값이다. 조회마다 읽어 주지 않는다(`role="status"` 아님).
 */
export function QuotaOverview({
  state,
  onRetry,
}: QuotaOverviewProps): ReactElement {
  const titleRef = useRef<HTMLHeadingElement>(null);

  // 누르면 버튼이 사라지므로 초점을 영역 제목으로 옮긴 뒤 다시 부른다.
  const handleRetry = (): void => {
    titleRef.current?.focus();
    onRetry();
  };

  return (
    <section className={styles.overview} aria-labelledby="quota-title">
      <div className={styles.head}>
        <h2
          id="quota-title"
          ref={titleRef}
          tabIndex={-1}
          className={styles.title}
        >
          지금 실행 중인 자원
        </h2>
      </div>

      {state.status === 'ready' ? (
        <ul className={styles.cards}>
          {quotaCards(state.quota).map(({ kind, view }) => (
            <li key={kind} className={styles.card}>
              {/* 머리 한 줄(053): 왼쪽 제목, 오른쪽 남은 양. 좁으면 남은 양이 아래로 내려간다. */}
              <div className={styles.cardHead}>
                <h3 className={styles.cardTitle}>{CARD_TITLES[kind]}</h3>
                <p className={styles.message} data-reached={view.reached}>
                  {view.message}
                </p>
              </div>
              <p className={styles.value} data-reached={view.reached}>
                <span className={styles.used}>{view.used}</span>{' '}
                <span className={styles.limit}>/ {view.limit}</span>
              </p>
              <QuotaBar ratio={view.ratio} reached={view.reached} />
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.placeholder}>
          <p className={styles.placeholderText}>
            {PLACEHOLDER_TEXT[state.status]}
          </p>
          {state.status === 'failed' && (
            <Button onClick={handleRetry} aria-label="쿼터 다시 시도">
              다시 시도
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

import type { ReactElement } from 'react';
import { Link } from 'react-router';
import { formatAmount, formatDuration } from '../lib/usageFormat';
import type { MonthUsageView } from '../types/usage';
import { Button } from './Button';
import card from './DetailCard.module.css';

export type WorkspaceMonthUsageProps = {
  usage: MonthUsageView;
  onRetry: () => void;
};

/** 고른 결과에 따른 본문(027 SPEC "이번 달 사용" 표). 금액은 서버 문자열 그대로 보인다. */
function UsageBody({ usage, onRetry }: WorkspaceMonthUsageProps): ReactElement {
  switch (usage.status) {
    case 'loading':
      return <p className={card.text}>불러오는 중…</p>;
    case 'failed':
      return (
        <div>
          <p className={card.text}>이번 달 사용을 불러오지 못했어요.</p>
          <div className={card.buttons}>
            <Button
              size="sm"
              variant="secondary"
              aria-label="이번 달 사용 다시 시도"
              onClick={onRetry}
            >
              다시 시도
            </Button>
          </div>
        </div>
      );
    case 'ready':
      break;
  }
  const { selection } = usage;
  if (selection.kind === 'ambiguous') {
    return (
      <p className={card.text}>
        같은 이름으로 다시 만든 workspace라 여기서는 구분할 수 없어요. 사용량
        화면에서 확인해 주세요.
      </p>
    );
  }
  const amount = selection.kind === 'one' ? selection : null;
  return (
    <dl className={card.figures}>
      <div>
        <dt>사용 시간</dt>
        <dd>{amount === null ? '0분' : formatDuration(amount.usageMs)}</dd>
      </div>
      <div>
        <dt>금액</dt>
        <dd className={card.amount}>
          {formatAmount(amount === null ? '0.00' : amount.amount)}
        </dd>
      </div>
    </dl>
  );
}

/**
 * 상세 화면의 이번 달 사용(027 SPEC "이번 달 사용", 053 "상세 카드"). 머리 오른쪽에 사용량 화면 링크,
 * 값은 큰 숫자 두 칸, 아래 반영 지연 안내.
 */
export function WorkspaceMonthUsage({
  usage,
  onRetry,
}: WorkspaceMonthUsageProps): ReactElement {
  return (
    <section className={card.card} aria-labelledby="workspace-usage-title">
      <div className={card.head}>
        <h2 id="workspace-usage-title" className={card.heading}>
          이번 달 사용
        </h2>
        <Link to="/usage" className={card.link}>
          사용량 보기
        </Link>
      </div>
      <UsageBody usage={usage} onRetry={onRetry} />
      <p className={card.note}>최근 사용은 몇 분 늦게 반영돼요.</p>
    </section>
  );
}

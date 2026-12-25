import { useRef, type ReactElement } from 'react';
import { Button } from './Button';
import { formatMonthTitle } from '../lib/usageMonth';
import type { UsageMonth } from '../types/usage';
import styles from './UsageMonthNav.module.css';

export type UsageMonthNavProps = {
  /** 보이는 달. 모르면 null(달 글자를 비운다. 영역 제목 "월 사용량"이 이미 있다. 이동 버튼은 부모가 끈다). */
  month: UsageMonth | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  /** 다음 달로 가면 다음 달 버튼이 꺼지는지(그때 초점을 이전 달로 옮긴다). */
  nextIsLast: boolean;
  /** 사용량을 불러오는 중이면 새로 고침 아이콘이 돈다(044). 버튼은 켜진 채다. */
  loading: boolean;
  onPrev: () => void;
  onNext: () => void;
  onReload: () => void;
};

/*
 * 아이콘(044). 버튼 이름은 `aria-label`이 정하므로 그림은 읽히지 않는다.
 * 사용량 화면 버튼 안에는 `aria-hidden`을 두지 않는다(024 "사용량 화면의 장식").
 */
function ChevronIcon({
  direction,
}: {
  direction: 'left' | 'right';
}): ReactElement {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" focusable="false">
      <path d={direction === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
    </svg>
  );
}

function ReloadIcon({ spinning }: { spinning: boolean }): ReactElement {
  return (
    <svg
      className={spinning ? `${styles.icon} ${styles.spinning}` : styles.icon}
      viewBox="0 0 24 24"
      focusable="false"
      data-spinning={spinning}
    >
      <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />
    </svg>
  );
}

/**
 * 사용량 화면의 달 이동 줄("월 사용량" 영역 머리의 오른쪽): 이전 달 ‹, 달 제목 글자, 다음 달 ›, 새로 고침 ↻(늘 켜짐).
 * 버튼은 30px 정사각 아이콘이고 이름은 `aria-label`로만 준다(보이는 툴팁 없음, 044).
 * 영역 제목(`h2` "월 사용량")은 page가 그린다. 화면 상태와 상관없이 늘 그려,
 * 누른 버튼이 사라져 초점을 잃는 일이 없게 한다. 바뀐 제목은 늘 그려 둔 status 영역이 읽어 준다.
 * 다음 달을 눌러 다음 달 버튼이 꺼지게 되면(마지막 달에 닿음) 누를 때 초점을 이전 달 버튼으로 옮긴다.
 */
export function UsageMonthNav({
  month,
  canGoPrev,
  canGoNext,
  nextIsLast,
  loading,
  onPrev,
  onNext,
  onReload,
}: UsageMonthNavProps): ReactElement {
  const prevRef = useRef<HTMLButtonElement>(null);
  const title = month === null ? '' : formatMonthTitle(month);

  return (
    <div className={styles.nav}>
      <Button
        ref={prevRef}
        size="iconSm"
        aria-label="이전 달"
        onClick={onPrev}
        disabled={!canGoPrev}
      >
        <ChevronIcon direction="left" />
      </Button>
      {title !== '' && <p className={styles.title}>{title}</p>}
      <Button
        size="iconSm"
        aria-label="다음 달"
        onClick={() => {
          // 누를 때 정한다. 렌더 뒤 결과로 정하면 달이 바뀌지 않은 누름의 표시가 남는다.
          if (nextIsLast) prevRef.current?.focus();
          onNext();
        }}
        disabled={!canGoNext}
      >
        <ChevronIcon direction="right" />
      </Button>
      <Button size="iconSm" aria-label="새로 고침" onClick={onReload}>
        <ReloadIcon spinning={loading} />
      </Button>
      <p role="status" className={styles.announce}>
        {title}
      </p>
    </div>
  );
}

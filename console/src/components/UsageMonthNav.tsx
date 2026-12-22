import { useRef, type ReactElement, type Ref } from 'react';
import { formatMonthTitle } from '../lib/usageMonth';
import type { UsageMonth } from '../types/usage';
import styles from './UsageMonthNav.module.css';

export type UsageMonthNavProps = {
  /** 보이는 달. 모르면 null(제목은 "사용량", 이동 버튼은 부모가 끈다). */
  month: UsageMonth | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  /** 다음 달로 가면 다음 달 버튼이 꺼지는지(그때 초점을 이전 달로 옮긴다). */
  nextIsLast: boolean;
  onPrev: () => void;
  onNext: () => void;
  onReload: () => void;
  /** 다시 시도 뒤 page가 초점을 옮길 제목. */
  titleRef?: Ref<HTMLHeadingElement>;
};

/**
 * 사용량 화면의 달 이동 줄: 달 제목, 이전 달·다음 달·새로 고침(늘 켜짐). 화면 상태와 상관없이 늘 그려,
 * 누른 버튼이 사라져 초점을 잃는 일이 없게 한다. 바뀐 제목은 늘 그려 둔 status 영역이 읽어 준다.
 * 다음 달을 눌러 다음 달 버튼이 꺼지게 되면(마지막 달에 닿음) 누를 때 초점을 이전 달 버튼으로 옮긴다.
 */
export function UsageMonthNav({
  month,
  canGoPrev,
  canGoNext,
  nextIsLast,
  onPrev,
  onNext,
  onReload,
  titleRef,
}: UsageMonthNavProps): ReactElement {
  const prevRef = useRef<HTMLButtonElement>(null);
  const title = month === null ? '사용량' : formatMonthTitle(month);

  return (
    <div className={styles.nav}>
      <h1 ref={titleRef} tabIndex={-1} className={styles.title}>
        {title}
      </h1>
      <p role="status" className={styles.announce}>
        {month === null ? '' : title}
      </p>
      <div className={styles.buttons}>
        <button
          ref={prevRef}
          type="button"
          className={styles.button}
          onClick={onPrev}
          disabled={!canGoPrev}
        >
          이전 달
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            // 누를 때 정한다. 렌더 뒤 결과로 정하면 달이 바뀌지 않은 누름의 표시가 남는다.
            if (nextIsLast) prevRef.current?.focus();
            onNext();
          }}
          disabled={!canGoNext}
        >
          다음 달
        </button>
        <button type="button" className={styles.button} onClick={onReload}>
          새로 고침
        </button>
      </div>
    </div>
  );
}

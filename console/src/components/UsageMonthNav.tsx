import { useEffect, useRef, type ReactElement, type Ref } from 'react';
import { formatMonthTitle } from '../lib/usageMonth';
import type { UsageMonth } from '../types/usage';
import styles from './UsageMonthNav.module.css';

export type UsageMonthNavProps = {
  /** 보이는 달. 모르면 null(제목은 "사용량", 이동 버튼은 부모가 끈다). */
  month: UsageMonth | null;
  canGoPrev: boolean;
  canGoNext: boolean;
  canReload: boolean;
  onPrev: () => void;
  onNext: () => void;
  onReload: () => void;
  /** 다시 시도 뒤 page가 초점을 옮길 제목. */
  titleRef?: Ref<HTMLHeadingElement>;
};

/**
 * 사용량 화면의 달 이동 줄: 달 제목, 이전 달·다음 달·새로 고침. 화면 상태와 상관없이 늘 그려,
 * 누른 버튼이 사라져 초점을 잃는 일이 없게 한다. 바뀐 제목은 늘 그려 둔 status 영역이 읽어 준다.
 * 다음 달을 눌러 다음 달 버튼이 꺼지면(이번 달에 닿음) 초점을 이전 달 버튼으로 옮긴다.
 */
export function UsageMonthNav({
  month,
  canGoPrev,
  canGoNext,
  canReload,
  onPrev,
  onNext,
  onReload,
  titleRef,
}: UsageMonthNavProps): ReactElement {
  const prevRef = useRef<HTMLButtonElement>(null);
  const pressedNext = useRef(false);
  const title = month === null ? '사용량' : formatMonthTitle(month);

  // 다음 달을 누르면 URL이 바뀌어 달이 바뀐다. 그 렌더에서 다음 달 버튼이 꺼졌으면 초점을 옮긴다.
  // 전제: 다음 달 버튼은 켜져 있을 때만 눌리고, 누르면 언제나 달이 바뀐다(effect가 돌아 플래그를
  // 지운다). 누르고도 달이 바뀌지 않는 흐름이 생기면 플래그가 남아 나중에 잘못 옮길 수 있다.
  useEffect(() => {
    if (!pressedNext.current) return;
    pressedNext.current = false;
    if (!canGoNext) prevRef.current?.focus();
    // 달은 렌더마다 새 객체일 수 있어 값(제목 문자열)으로 비교한다.
  }, [title, canGoNext]);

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
            pressedNext.current = true;
            onNext();
          }}
          disabled={!canGoNext}
        >
          다음 달
        </button>
        <button
          type="button"
          className={styles.button}
          onClick={onReload}
          disabled={!canReload}
        >
          새로 고침
        </button>
      </div>
    </div>
  );
}

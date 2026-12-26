import { useState, type CSSProperties, type ReactElement } from 'react';
import type { NextRefresh } from '../types/workspace';
import styles from './RefreshIndicator.module.css';

export type RefreshIndicatorProps = {
  /** 지금(또는 직전) 예약 간격의 초. 아직 모르면 null(글자 없음). 간격은 글자에 적지 않고 막대 시간으로만 보인다. */
  seconds: number | null;
  /** 예약된 다음 요청. 요청 중이면 null(빈 막대). */
  nextRefresh: NextRefresh | null;
};

/**
 * 줄어드는 막대 하나. 예약마다 새로 그린다(부르는 쪽이 `at`을 key로 준다). 화면에 늦게 들어와도(목록으로 옮겨 옴)
 * 이미 지난 시간만큼 앞당겨 시작한다. 매 프레임 그리지 않고 CSS 애니메이션이 줄인다.
 */
function CountdownFill({ at, delayMs }: NextRefresh): ReactElement {
  // 처음 그릴 때의 지난 시간. 다시 그려도 바뀌지 않는다.
  const [elapsedMs] = useState(() =>
    Math.min(Math.max(Date.now() - at, 0), delayMs),
  );
  return (
    <span
      className={styles.fill}
      data-counting=""
      // 시간은 CSS 변수로 넘긴다(애니메이션 속성은 CSS가 이 변수로 정한다).
      style={
        {
          '--drain-duration': `${delayMs}ms`,
          '--drain-delay': `-${elapsedMs}ms`,
        } as CSSProperties
      }
    />
  );
}

/**
 * 다음 목록 새로 고침까지 남은 시간(049 SPEC "다음 새로 고침 막대"). 콘솔의 폴링 주기이고 operator 주기가 아니다.
 * 글자는 간격(5초·30초)을 적지 않는다. 간격이 바뀔 때 글자가 흔들리지 않게 했다(2026-12-27). 막대는 장식이다. 글자는 바뀌어도 알리지 않는다(`role="status"` 아님).
 * 움직임 줄이기 설정이면 CSS가 막대를 숨긴다.
 */
export function RefreshIndicator({
  seconds,
  nextRefresh,
}: RefreshIndicatorProps): ReactElement {
  return (
    <span className={styles.root}>
      {seconds !== null && <span className={styles.text}>자동 새로 고침</span>}
      <span className={styles.track} aria-hidden="true">
        {nextRefresh !== null && (
          <CountdownFill
            key={nextRefresh.at}
            at={nextRefresh.at}
            delayMs={nextRefresh.delayMs}
          />
        )}
      </span>
    </span>
  );
}

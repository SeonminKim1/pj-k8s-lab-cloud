import type { ReactElement } from 'react';
import type { SizeLevelView } from '../types/workspace';
import styles from './SizeLevel.module.css';

/** 단계 막대 높이(px): 마지막 막대가 가장 높고 앞으로 갈수록 4px씩 낮다(최소 4px, 042 SPEC "크기 칸"). */
const LEVEL_BAR_MAX = 14;
const LEVEL_BAR_STEP = 4;
const LEVEL_BAR_MIN = 4;

function levelBarHeight(index: number, total: number): number {
  return Math.max(
    LEVEL_BAR_MIN,
    LEVEL_BAR_MAX - (total - 1 - index) * LEVEL_BAR_STEP,
  );
}

export type SizeLevelProps = {
  level: SizeLevelView;
};

/** 크기 단계 막대(장식, 042). 목록 표와 요금 표가 함께 쓴다(049). 화면 읽기는 옆의 크기 이름으로 읽는다. */
export function SizeLevel({ level }: SizeLevelProps): ReactElement {
  return (
    <span className={styles.bars} aria-hidden="true">
      {Array.from({ length: level.total }, (_, index) => (
        <span
          key={index}
          className={index < level.filled ? styles.filled : styles.bar}
          style={{ height: levelBarHeight(index, level.total) }}
        />
      ))}
    </span>
  );
}

import type { ReactElement } from 'react';
import type { SizeLevelView } from '../types/workspace';
import { SizeLevel } from './SizeLevel';
import styles from './SizeTag.module.css';

export type SizeTagProps = {
  size: string;
  /** 크기 목록 안 단계. 목록에 없거나 모르면 null(이름만). */
  level: SizeLevelView | null;
};

/** 인스턴스 유형 태그(052 SPEC "유형 태그"): 회색 바탕에 단계 막대(장식) + 굵은 이름. 목록·상세 개요·요금 표가 함께 쓴다. */
export function SizeTag({ size, level }: SizeTagProps): ReactElement {
  return (
    <span className={styles.tag}>
      {level !== null && <SizeLevel level={level} />}
      <span className={styles.name}>{size}</span>
    </span>
  );
}

import type { ReactElement } from 'react';
import type { SpecValue } from '../types/workspace';
import styles from './SpecText.module.css';

export type SpecTextProps = {
  /** 모르면 null("—"). */
  value: SpecValue | null;
};

/**
 * 사양 값(052·053): 숫자는 본문, 단위는 12px 보조 글자. 단위도 숨기지 않고 이어 읽힌다.
 * 목록 표의 CPU·메모리 칸과 상세 개요가 함께 쓴다.
 */
export function SpecText({ value }: SpecTextProps): ReactElement {
  if (value === null) return <>—</>;
  return (
    <>
      {value.value}
      <span className={styles.unit}> {value.unit}</span>
    </>
  );
}

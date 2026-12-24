import type { ReactElement } from 'react';
import styles from './SizeTag.module.css';

export type SizeTagProps = {
  /** 크기 값(`small` 등). 받은 그대로 보인다. */
  size: string;
};

/**
 * 크기 태그(037 SPEC "크기 태그"). 목록 표의 크기 칸과 상세 개요의 크기 값이 쓴다.
 * 상태가 아니라서 색·앞 표시로 구분하지 않고 옅은 배경과 테두리만 둔다(`StatusBadge`와 나눈다).
 */
export function SizeTag({ size }: SizeTagProps): ReactElement {
  return <span className={styles.tag}>{size}</span>;
}

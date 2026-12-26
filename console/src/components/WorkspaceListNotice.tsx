import type { ReactElement } from 'react';
import { Link } from 'react-router';
import styles from './WorkspaceListNotice.module.css';

/** 띠의 항목(049 SPEC "목록 안내 띠"). 운영 설정 값(자동 중지 시간 등)은 적지 않는다. */
const NOTICE_PARTS = [
  '오래 쓰지 않으면 자동으로 중지돼요',
  '실행 한도를 넘으면 자리가 날 때 자동으로 시작돼요',
  '중지해도 파일은 남아요',
] as const;

/**
 * 목록 위 한 줄 안내 띠(049, 039 카드를 대신한다). 읽기 전용이고 `role="status"`가 아니다.
 * 좁은 화면에서는 항목 사이에서만 줄을 바꾼다(항목 안은 낱말 단위).
 */
export function WorkspaceListNotice(): ReactElement {
  return (
    <p className={styles.notice}>
      {NOTICE_PARTS.map((part, index) => (
        <span key={part} className={styles.part}>
          {index > 0 && (
            <span className={styles.dot} aria-hidden="true">
              ·
            </span>
          )}
          {part}
        </span>
      ))}
      <Link to="/pricing" className={styles.link}>
        요금 보기
      </Link>
    </p>
  );
}

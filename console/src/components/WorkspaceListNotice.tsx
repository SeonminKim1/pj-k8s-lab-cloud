import type { ReactElement } from 'react';
import { Link } from 'react-router';
import styles from './WorkspaceListNotice.module.css';

/**
 * 띠의 항목(050 SPEC "목록 안내 띠"): 앞 글자, 굵게 할 핵심 말, 뒤 글자. 운영 설정 값(자동 중지 시간 등)은 적지
 * 않는다(049).
 */
const NOTICE_ITEMS = [
  { before: '오래 쓰지 않으면 ', strong: '자동으로 중지', after: '돼요' },
  {
    before: '실행 한도를 넘으면 ',
    strong: '자리가 날 때 자동으로 시작',
    after: '돼요',
  },
  { before: '중지해도 ', strong: '파일은 남아요', after: '' },
] as const;

/**
 * 목록 위 안내 띠(049, 050에서 세 줄 목록으로). 읽기 전용이고 `role="status"`가 아니다. "요금 보기"는 넓은 화면에서
 * 오른쪽 위, 좁은 화면에서 목록 아래에 둔다.
 */
export function WorkspaceListNotice(): ReactElement {
  return (
    <div className={styles.notice}>
      <ul className={styles.list}>
        {NOTICE_ITEMS.map((item) => (
          <li key={item.strong}>
            {item.before}
            <strong className={styles.strong}>{item.strong}</strong>
            {item.after}
          </li>
        ))}
      </ul>
      <Link to="/pricing" className={styles.link}>
        요금 보기
      </Link>
    </div>
  );
}

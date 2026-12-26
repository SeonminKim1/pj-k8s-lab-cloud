import type { ReactElement } from 'react';
import { Link } from 'react-router';
import styles from './PricingRules.module.css';

/**
 * 과금 방식 목록(049 SPEC "과금 방식"). 운영 설정 값(자동 중지 시간·단가)은 적지 않는다.
 * 마지막 항목 끝에 사용량 화면 링크를 둔다.
 */
export function PricingRules(): ReactElement {
  return (
    <section className={styles.rules} aria-labelledby="pricing-rules-title">
      <h2 id="pricing-rules-title" className={styles.title}>
        과금 방식
      </h2>
      <ul className={styles.list}>
        <li>
          준비가 끝나 접속할 수 있는 동안만 초 단위로 과금돼요. 중지 중이면
          완전히 멈출 때까지 과금돼요.
        </li>
        <li>
          중지하면 과금되지 않아요. 디스크는 과금하지 않아서 중지해도 파일은
          요금 없이 남아요.
        </li>
        <li>오래 쓰지 않으면 자동으로 중지돼요.</li>
        <li>
          날짜와 달은 한국 시간 기준이고, 사용량은 몇 분 늦게 반영돼요.{' '}
          <Link to="/usage" className={styles.link}>
            사용량 보기
          </Link>
        </li>
      </ul>
    </section>
  );
}

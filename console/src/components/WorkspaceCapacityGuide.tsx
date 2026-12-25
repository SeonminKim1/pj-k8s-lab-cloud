import { Fragment, useId, type ReactElement } from 'react';
import type { CapacityGuideView, CapacityPart } from '../lib/workspaceCapacity';
import styles from './WorkspaceCapacityGuide.module.css';

export type WorkspaceCapacityGuideProps = {
  guide: CapacityGuideView;
};

/** 규칙 한 줄: 앞, 강조 낱말, 뒤(044 SPEC "규칙 목록"). */
type RuleText = readonly [before: string, emphasis: string, after: string];

/** 규칙 안내(039 SPEC "규칙 안내"). 운영 설정(자동 중지 시간, 단가)은 적지 않는다. */
const CAPACITY_GUIDE_RULES: readonly RuleText[] = [
  [
    '준비가 끝나 접속할 수 있는 동안만 ',
    '초 단위',
    '로 과금돼요. 중지 중이면 완전히 멈출 때까지 과금돼요.',
  ],
  [
    '오래 쓰지 않으면 ',
    '자동으로 중지돼요',
    '. 다시 시작하면 이어서 쓸 수 있어요.',
  ],
  [
    '중지해도 파일은 남고 ',
    '보관 요금은 없어요',
    '. 삭제하면 파일도 함께 지워져요.',
  ],
];

/**
 * 항목을 "·"(읽지 않음)로 잇는다. 항목은 inline-block이라 항목 사이에서 먼저 줄바꿈되고,
 * "·"는 앞 항목 끝에 붙여 줄 머리에 오지 않게 한다.
 */
function Parts({
  parts,
}: {
  parts: readonly (string | CapacityPart)[];
}): ReactElement {
  return (
    <>
      {parts.map((part, index) => {
        const { text, strong } =
          typeof part === 'string' ? { text: part, strong: false } : part;
        return (
          <Fragment key={text}>
            {index > 0 && ' '}
            <span className={styles.part}>
              {strong ? <strong className={styles.em}>{text}</strong> : text}
              {index < parts.length - 1 && (
                <span className={styles.dot} aria-hidden="true">
                  {' ·'}
                </span>
              )}
            </span>
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * 목록 표 아래 "실행 여유와 요금" 카드(039, 044): 요약 줄, 크기별 실행 여유, 요금·자동 중지·파일 규칙.
 * 읽기 전용이고 `role="status"`가 아니다(폴링마다 읽지 않게, 사이드바 요약과 같다).
 */
export function WorkspaceCapacityGuide({
  guide,
}: WorkspaceCapacityGuideProps): ReactElement {
  const titleId = useId();
  const { capacity } = guide;
  return (
    <section className={styles.card} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        실행 여유와 요금
      </h2>
      <p className={styles.line}>
        <Parts parts={guide.summary} />
      </p>
      <div className={styles.capacity}>
        {capacity.kind === 'sizes' && (
          <p className={styles.line}>
            <span className={styles.label}>지금 더 실행할 수 있어요</span>{' '}
            <Parts parts={capacity.parts} />
          </p>
        )}
        {capacity.kind === 'full' && (
          <p className={styles.line}>{capacity.text}</p>
        )}
        {capacity.kind === 'message' ? (
          <p className={styles.line}>{capacity.text}</p>
        ) : (
          <p className={styles.sub}>{capacity.remaining}</p>
        )}
      </div>
      <ul className={styles.rules}>
        {CAPACITY_GUIDE_RULES.map(([before, emphasis, after]) => (
          <li key={emphasis}>
            {before}
            <strong className={styles.em}>{emphasis}</strong>
            {after}
          </li>
        ))}
      </ul>
    </section>
  );
}

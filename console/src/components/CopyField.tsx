import type { ReactElement } from 'react';
import { Button } from './Button';
import styles from './CopyField.module.css';
import { Tooltip } from './Tooltip';

/** 값 칸에 보일 것: 글자(잘리면 툴팁), 아직 없음 안내, 가림(토큰). */
export type CopyFieldValue =
  | { kind: 'text'; text: string }
  | { kind: 'empty'; text: string }
  | { kind: 'masked' };

export type CopyFieldProps = {
  /** 보이는 라벨(`dt`). */
  label: string;
  value: CopyFieldValue;
  /** 복사 버튼의 이름. 복사됨이어도 바꾸지 않는다(초점이 있을 때 다시 읽히지 않게). */
  buttonName: string;
  enabled: boolean;
  /** 성공 뒤 2초 동안 true. 꺼진 버튼에는 보이지 않는다. */
  copied: boolean;
  /** 클릭 핸들러에서 await 없이 부른다(클립보드). */
  onCopy: () => void;
};

/** 가린 토큰 자리의 점 개수. 실제 토큰 길이와 상관없다. */
const MASK = '•'.repeat(24);

/**
 * 접속 카드의 값 칸 하나(053 SPEC "접속 카드"): 라벨, 값(한 줄 말줄임), 오른쪽 끝 복사 버튼.
 * `<dl>` 안에 둔다(라벨 `dt` + 값 칸 `dd`).
 */
export function CopyField({
  label,
  value,
  buttonName,
  enabled,
  copied,
  onCopy,
}: CopyFieldProps): ReactElement {
  const showCopied = enabled && copied;
  return (
    <div className={styles.field}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.box}>
        <FieldValue value={value} />
        <Button
          variant={showCopied ? 'success' : 'secondary'}
          size="sm"
          className={styles.copy}
          aria-label={buttonName}
          disabled={!enabled}
          onClick={onCopy}
        >
          {showCopied ? <CheckIcon /> : <CopyIcon />}
          {showCopied ? '복사됨' : '복사'}
        </Button>
      </dd>
    </div>
  );
}

function FieldValue({ value }: { value: CopyFieldValue }): ReactElement {
  if (value.kind === 'masked') {
    return (
      <span className={`${styles.value} ${styles.masked}`}>
        <span aria-hidden="true">{MASK}</span>
        <span className={styles.srOnly}>화면에 보이지 않아요</span>
      </span>
    );
  }
  if (value.kind === 'empty') {
    return (
      <span className={`${styles.value} ${styles.empty}`}>{value.text}</span>
    );
  }
  return (
    <Tooltip text={value.text} onlyWhenTruncated>
      {/* URL은 식별자라 자동 번역에서 뺀다. */}
      <span className={`${styles.value} ${styles.mono}`} translate="no">
        {value.text}
      </span>
    </Tooltip>
  );
}

function CopyIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1" />
    </svg>
  );
}

function CheckIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 8.5l3 3 7-7" />
    </svg>
  );
}

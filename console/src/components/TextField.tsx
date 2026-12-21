import { useId, type ReactElement, type RefObject } from 'react';
import type { ErrorDetail } from '../errors/AppError';
import styles from './TextField.module.css';

export type TextFieldProps = {
  label: string;
  type: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  /** 처리 중에는 고칠 수 없다. `disabled`가 아니라 초점이 남는 `readOnly`다. */
  readOnly: boolean;
  error: ErrorDetail | null;
  /** 입력란 아래의 안내(예: "8~128자"). */
  hint?: string;
  inputRef: RefObject<HTMLInputElement | null>;
  /** 모바일 키보드의 자동 대문자(`none`이면 끈다). */
  autoCapitalize?: string;
  /** iOS Safari의 자동 고침(`off`면 끈다). */
  autoCorrect?: string;
  spellCheck?: boolean;
};

/** label·입력란·필드 에러. 에러와 안내는 `aria-describedby`로 입력란에 잇는다. */
export function TextField({
  label,
  type,
  value,
  onChange,
  autoComplete,
  readOnly,
  error,
  hint,
  inputRef,
  autoCapitalize,
  autoCorrect,
  spellCheck,
}: TextFieldProps): ReactElement {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy =
    [hint === undefined ? null : hintId, error === null ? null : errorId]
      .filter((value) => value !== null)
      .join(' ') || undefined;

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        className={styles.input}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        spellCheck={spellCheck}
        readOnly={readOnly}
        aria-invalid={error !== null}
        aria-describedby={describedBy}
      />
      {hint !== undefined && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error !== null && (
        <p id={errorId} className={styles.error}>
          {error.message}
        </p>
      )}
    </div>
  );
}

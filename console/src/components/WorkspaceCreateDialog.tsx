import {
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type RefObject,
} from 'react';
import type { ErrorDetail } from '../errors/AppError';
import type { SizeChoiceState } from '../lib/workspaceCreateReducer';
import {
  formatBytes,
  formatCpu,
  formatPricePerHour,
} from '../lib/workspaceSizeFormat';
import type { WorkspaceSizeOption } from '../types/workspace';
import { Button } from './Button';
import { NoticeBar } from './NoticeBar';
import { SubmitButton } from './SubmitButton';
import { TextField } from './TextField';
import styles from './WorkspaceCreateDialog.module.css';

/** 이름 칸 아래 안내. 백엔드 `WORKSPACE_NAME_RULE`을 바꾸면 함께 고친다(SPEC 넘김 규칙). */
export const WORKSPACE_NAME_HINT =
  "영소문자로 시작하고 영소문자·숫자·'-'만, 30자 이하. 영소문자나 숫자로 끝나야 해요.";

/** 크기 선택지 아래 과금 안내(021 넘김 규칙). 머리 아래 글머리 기호 목록으로 보인다(044). */
const BILLING_NOTE_ITEMS: readonly string[] = [
  '가격은 지금 기준이에요.',
  '실행 중인 시간만큼 초 단위로 과금돼요.',
  '디스크는 과금하지 않아요.',
];

export type WorkspaceCreateDialogProps = {
  name: string;
  nameError: ErrorDetail | null;
  nameInputRef: RefObject<HTMLInputElement | null>;
  onNameChange: (name: string) => void;
  sizes: SizeChoiceState;
  onSelectSize: (size: string) => void;
  onRetrySizes: () => void;
  /** 알림 영역 문구(만들기 에러 또는 크기 불러오기 실패). */
  alert: ErrorDetail | null;
  submitting: boolean;
  onSubmit: () => void;
  /**
   * 취소·닫기 버튼·Esc. 닫기는 언제나 부모가 이 컴포넌트를 내려서(언마운트) 한다. Esc 반복에서는
   * `cancel`과 `close`로 두 번 불릴 수 있으므로 멱등하게 둔다.
   */
  onClose: () => void;
};

/** 크기 하나의 사양 문구("0.5 vCPU · 메모리 1 GiB · 디스크 5 GiB"). */
function specText(option: WorkspaceSizeOption): string {
  return `${formatCpu(option.cpuMillicores)} · 메모리 ${formatBytes(option.memoryBytes)} · 디스크 ${formatBytes(option.storageBytes)}`;
}

/**
 * workspace 만들기 대화상자(표시 전용). 마운트하면 `showModal`로 열고, 브라우저가 닫으려 하면(Esc의
 * `cancel`, 또는 막을 수 없는 `close`) 직접 닫지 않고 `onClose`로 올린다. 초점은 hook이 옮긴다.
 */
export function WorkspaceCreateDialog({
  name,
  nameError,
  nameInputRef,
  onNameChange,
  sizes,
  onSelectSize,
  onRetrySizes,
  alert,
  submitting,
  onSubmit,
  onClose,
}: WorkspaceCreateDialogProps): ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const radioName = useId();

  // StrictMode의 effect 두 번 실행에서 이미 열린 dialog에 showModal을 부르면 예외가 난다.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // 취소할 수 없는 cancel(Chrome의 Esc 반복)이어도 부모가 닫게 한다.
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
    >
      <form
        className={styles.form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            workspace 만들기
          </h2>
          <Button
            variant="ghost"
            size="sm"
            className={styles.close}
            onClick={onClose}
            aria-label="닫기"
          >
            ×
          </Button>
        </div>

        <NoticeBar message={alert?.message ?? null} tone="error" />

        <TextField
          label="이름"
          type="text"
          value={name}
          onChange={onNameChange}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          readOnly={submitting}
          error={nameError}
          hint={WORKSPACE_NAME_HINT}
          inputRef={nameInputRef}
        />

        <fieldset className={styles.sizes}>
          <legend className={styles.legend}>인스턴스 유형</legend>
          {sizes.status === 'loading' && (
            <p className={styles.text}>불러오는 중…</p>
          )}
          {sizes.status === 'failed' && (
            <Button onClick={onRetrySizes}>인스턴스 유형 다시 시도</Button>
          )}
          {sizes.status === 'ready' && (
            <>
              <ul className={styles.options}>
                {sizes.options.map((option) => (
                  <li key={option.size}>
                    <label className={styles.option}>
                      <input
                        type="radio"
                        name={radioName}
                        value={option.size}
                        checked={sizes.selected === option.size}
                        aria-disabled={submitting}
                        onChange={() => onSelectSize(option.size)}
                      />
                      <span className={styles.optionBody}>
                        {/* 공백 텍스트: 라디오 이름이 CSS 배치와 상관없이 띄어 읽히게 한다. */}
                        <span className={styles.optionName}>{option.size}</span>{' '}
                        <span className={styles.optionSpec}>
                          {specText(option)}
                        </span>{' '}
                        <span className={styles.optionPrice}>
                          {formatPricePerHour(option.pricePerHour)}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className={styles.note}>
                <p className={styles.noteTitle}>요금 안내</p>
                <ul className={styles.noteList}>
                  {BILLING_NOTE_ITEMS.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </fieldset>

        <div className={styles.actions}>
          <Button block onClick={onClose}>
            취소
          </Button>
          <SubmitButton
            label="만들기"
            busyLabel="만드는 중…"
            busy={submitting}
            locked={sizes.status !== 'ready'}
          />
        </div>
      </form>
    </dialog>
  );
}

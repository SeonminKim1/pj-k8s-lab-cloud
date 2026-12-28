import { useRef, useState, type ReactElement } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';
import { TextField } from './TextField';
import styles from './WorkspaceDeleteDialog.module.css';

export type WorkspaceDeleteDialogProps = {
  name: string;
  size: string;
  /** 020 버튼 조건의 삭제가 켜져 있는지(삭제 중·처리 중·알 수 없음이면 false). */
  canDelete: boolean;
  /** 이름이 같고 켜져 있을 때 삭제를 누름. 화면은 모달을 닫고 삭제를 요청한다. */
  onConfirm: () => void;
  /** 취소·Esc·닫기. */
  onClose: () => void;
};

/**
 * 삭제 모달(SPEC "삭제 모달"). 이름을 정확히 입력해야(공백·대소문자 무시 없음) 삭제 버튼이 켜진다.
 * 입력값은 이 모달의 지역 상태다. 화면은 `key={name}`으로 그려 대상이 바뀌면 처음부터 다시 연다.
 */
export function WorkspaceDeleteDialog({
  name,
  size,
  canDelete,
  onConfirm,
  onClose,
}: WorkspaceDeleteDialogProps): ReactElement {
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const ready = canDelete && typed === name;

  return (
    <Modal title="workspace 삭제" onClose={onClose} initialFocusRef={inputRef}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onConfirm();
        }}
      >
        <dl className={styles.target}>
          <div>
            <dt>이름</dt>
            <dd>{name}</dd>
          </div>
          <div>
            <dt>인스턴스 유형</dt>
            <dd>{size}</dd>
          </div>
        </dl>
        <p className={styles.warning}>
          노트북의 파일(디스크)도 함께 지워지고 되돌릴 수 없어요. 정리가 끝날
          때까지 같은 이름은 다시 쓸 수 없어요.
        </p>
        <TextField
          label={`확인을 위해 ${name}을(를) 입력하세요`}
          type="text"
          value={typed}
          onChange={setTyped}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          readOnly={false}
          error={null}
          inputRef={inputRef}
        />
        {!canDelete && (
          <p className={styles.blocked}>지금은 삭제할 수 없는 상태예요.</p>
        )}
        <div className={styles.buttons}>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button
            type="submit"
            variant="danger"
            disabled={!ready}
            aria-label={`${name} 삭제`}
          >
            삭제
          </Button>
        </div>
      </form>
    </Modal>
  );
}

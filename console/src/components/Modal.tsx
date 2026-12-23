import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button } from './Button';
import styles from './Modal.module.css';

export type ModalProps = {
  /** 제목(`h2`). 대화상자의 이름이 된다(`aria-labelledby`). */
  title: string;
  /** 닫기 버튼·Esc. 여러 번 불려도 결과가 같아야 한다(Esc 반복). */
  onClose: () => void;
  /** 열 때 초점을 줄 요소. 없으면 브라우저 기본(첫 초점 가능 요소). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
};

/**
 * 공통 모달(SPEC "삭제 모달", 022 대화상자와 같은 방식). 마운트하면 `<dialog>`를 `showModal`로 열고(바깥은
 * inert), 닫으려 하면(Esc의 `cancel`, 막을 수 없는 `close`) 직접 닫지 않고 `onClose`로 올린다. 부모는 언마운트로
 * 닫는다. 닫힌 뒤 초점은 부모가 옮긴다(브라우저 자동 복귀는 DOM에서 빠진 dialog에서 일어나지 않는다).
 */
export function Modal({
  title,
  onClose,
  initialFocusRef,
  children,
}: ModalProps): ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // 열 때 한 번만 초점을 준다(showModal이 첫 초점 가능 요소인 닫기 버튼으로 보내므로 옮긴다).
  const focusInitial = useEffectEvent(() => {
    initialFocusRef?.current?.focus();
  });

  // StrictMode의 effect 두 번 실행에서 이미 열린 dialog에 showModal을 부르면 예외가 난다.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
    focusInitial();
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
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <Button
          variant="ghost"
          size="iconSm"
          onClick={onClose}
          aria-label="닫기"
        >
          ×
        </Button>
      </div>
      {children}
    </dialog>
  );
}

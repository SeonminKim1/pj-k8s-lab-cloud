import { useId, useRef, type ReactElement } from 'react';
import type {
  ActionAvailability,
  DisplayStatus,
  WorkspaceAction,
} from '../types/workspace';
import { Button, type ButtonVariant } from './Button';
import { StatusBadge } from './StatusBadge';
import styles from './WorkspaceCard.module.css';

export type WorkspaceCardProps = {
  name: string;
  size: string;
  status: DisplayStatus;
  /** 실패 사유 문구. 실패가 아니면 null. */
  failureText: string | null;
  /** 만든 시각(이미 보일 형식으로). */
  createdAtText: string;
  actions: Record<WorkspaceAction, ActionAvailability>;
  /**
   * 버튼 콜백. 동작이 시작됐으면 true를 돌려준다. 그러면 처리 중으로 이 카드의 버튼이 모두 꺼지므로
   * 초점을 카드 제목으로 옮긴다(꺼진 버튼에 있던 초점이 페이지 처음으로 사라지지 않게).
   */
  onOpen: () => boolean;
  onStop: () => boolean;
  onStart: () => boolean;
  onDelete: () => boolean;
};

type ButtonSpec = {
  action: WorkspaceAction;
  /** 모양(SPEC "화면별 종류"): 열기는 주 버튼, 삭제는 위험, 나머지는 보통. */
  variant: ButtonVariant;
  label: string;
  ariaLabel: string;
  onClick: () => boolean;
};

/** workspace 한 항목. 버튼 상태는 받은 그대로 그리고, 누르면 콜백으로 올린다. */
export function WorkspaceCard(props: WorkspaceCardProps): ReactElement {
  const { name, size, status, failureText, createdAtText, actions } = props;
  const nameId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const buttons: ButtonSpec[] = [
    {
      action: 'open',
      variant: 'primary',
      label: '열기',
      ariaLabel: `${name} 열기, 새 탭`,
      onClick: props.onOpen,
    },
    {
      action: 'stop',
      variant: 'secondary',
      label: '중지',
      ariaLabel: `${name} 중지`,
      onClick: props.onStop,
    },
    {
      action: 'start',
      variant: 'secondary',
      label: '시작',
      ariaLabel: `${name} 시작`,
      onClick: props.onStart,
    },
    {
      action: 'delete',
      variant: 'danger',
      label: '삭제',
      ariaLabel: `${name} 삭제`,
      onClick: props.onDelete,
    },
  ];

  return (
    <article
      className={
        status === 'running' ? `${styles.card} ${styles.running}` : styles.card
      }
      aria-labelledby={nameId}
    >
      <div className={styles.head}>
        <h2 id={nameId} ref={headingRef} tabIndex={-1} className={styles.name}>
          {name}
        </h2>
        <StatusBadge status={status} />
      </div>
      <dl className={styles.meta}>
        <div>
          <dt>크기</dt>
          <dd>{size}</dd>
        </div>
        <div>
          <dt>만든 시각</dt>
          <dd className={styles.number}>{createdAtText}</dd>
        </div>
      </dl>
      {failureText !== null && <p className={styles.failure}>{failureText}</p>}
      <div className={styles.actions}>
        {buttons
          .filter((button) => actions[button.action] !== 'hidden')
          .map((button) => (
            <Button
              key={button.action}
              variant={button.variant}
              size="sm"
              aria-label={button.ariaLabel}
              disabled={actions[button.action] === 'disabled'}
              onClick={() => {
                if (button.onClick()) headingRef.current?.focus();
              }}
            >
              {button.label}
            </Button>
          ))}
      </div>
    </article>
  );
}

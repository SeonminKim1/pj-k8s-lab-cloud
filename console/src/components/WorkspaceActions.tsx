import type { ReactElement } from 'react';
import type { RowActions } from '../types/workspace';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import { Button, type ButtonSize } from './Button';
import styles from './WorkspaceActions.module.css';

/** 새 탭으로 여는 표시(바깥 화살표). 이름에 "새 탭"이 있어 읽지 않는다(041 SPEC "동작 칸"). */
function ExternalIcon(): ReactElement {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"
        className={styles.stroke}
      />
    </svg>
  );
}

/** 시작 표시(재생 삼각형). 장식이라 읽지 않는다. */
function PlayIcon(): ReactElement {
  return (
    <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4.5v15l12.5-7.5z" className={styles.fill} />
    </svg>
  );
}

export type WorkspaceActionsProps = {
  name: string;
  actions: RowActions;
  /** 주 버튼 크기. 표는 `sm`, 상세 머리는 `md`. */
  size?: Extract<ButtonSize, 'md' | 'sm'>;
  /** 꺼진 주 버튼을 배경·테두리 없이 흐린 글자만 보인다(목록 표, 052 SPEC "목록 표"). */
  quietDisabled?: boolean;
  onOpen: (name: string) => void;
  onStart: (name: string) => void;
  onStop: (name: string) => void;
  /** 메뉴의 삭제: 화면이 삭제 모달을 연다. */
  onDeleteRequest: (name: string) => void;
  /** `⋯` 버튼 요소를 화면에 알린다(모달을 닫은 뒤 초점). 고정한 함수를 넘긴다. */
  menuButtonRef?: (element: HTMLButtonElement | null) => void;
};

/**
 * workspace 동작 배치(026 SPEC "동작 배치"): 주 버튼("↗ 열기" 또는 "▶ 시작", 041 SPEC "동작 칸") 하나와 `⋯` 메뉴(중지·삭제).
 * 목록 표의 행과 상세 화면 머리가 함께 쓴다. 버튼 이름에 workspace 이름을 넣는다.
 */
export function WorkspaceActions({
  name,
  actions,
  size = 'sm',
  quietDisabled = false,
  onOpen,
  onStart,
  onStop,
  onDeleteRequest,
  menuButtonRef,
}: WorkspaceActionsProps): ReactElement {
  const { primary } = actions;
  const menuItems: ActionMenuItem[] = actions.menu.map((item) =>
    item.action === 'stop'
      ? {
          key: 'stop',
          label: '중지',
          ariaLabel: `${name} 중지`,
          disabled: item.availability !== 'enabled',
          onSelect: () => onStop(name),
        }
      : {
          key: 'delete',
          label: '삭제',
          ariaLabel: `${name} 삭제`,
          disabled: item.availability !== 'enabled',
          danger: true,
          onSelect: () => onDeleteRequest(name),
        },
  );
  return (
    <div
      className={
        quietDisabled ? `${styles.actions} ${styles.quiet}` : styles.actions
      }
    >
      {primary.action === 'open' ? (
        <Button
          variant="primary"
          size={size}
          aria-label={`${name} JupyterLab 열기, 새 탭`}
          disabled={primary.availability !== 'enabled'}
          onClick={() => onOpen(name)}
          className={styles.primary}
        >
          <ExternalIcon />
          열기
        </Button>
      ) : (
        <Button
          variant="secondary"
          size={size}
          aria-label={`${name} 시작`}
          disabled={primary.availability !== 'enabled'}
          onClick={() => onStart(name)}
          className={styles.primary}
        >
          <PlayIcon />
          시작
        </Button>
      )}
      <ActionMenu
        label={`${name} 동작 더 보기`}
        items={menuItems}
        buttonRef={menuButtonRef}
      />
    </div>
  );
}

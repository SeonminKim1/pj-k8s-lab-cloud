import type { ReactElement } from 'react';
import type { RowActions } from '../types/workspace';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';
import { Button, type ButtonSize } from './Button';
import styles from './WorkspaceActions.module.css';

export type WorkspaceActionsProps = {
  name: string;
  actions: RowActions;
  /** 주 버튼 크기. 표는 `sm`, 상세 머리는 `md`. */
  size?: Extract<ButtonSize, 'md' | 'sm'>;
  onOpen: (name: string) => void;
  onStart: (name: string) => void;
  onStop: (name: string) => void;
  /** 메뉴의 삭제: 화면이 삭제 모달을 연다. */
  onDeleteRequest: (name: string) => void;
  /** `⋯` 버튼 요소를 화면에 알린다(모달을 닫은 뒤 초점). 고정한 함수를 넘긴다. */
  menuButtonRef?: (element: HTMLButtonElement | null) => void;
};

/**
 * workspace 동작 배치(026 SPEC "동작 배치"): 주 버튼("JupyterLab 열기 ↗" 또는 시작) 하나와 `⋯` 메뉴(중지·삭제).
 * 목록 표의 행과 상세 화면 머리가 함께 쓴다. 버튼 이름에 workspace 이름을 넣는다.
 */
export function WorkspaceActions({
  name,
  actions,
  size = 'sm',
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
    <div className={styles.actions}>
      {primary.action === 'open' ? (
        <Button
          variant="primary"
          size={size}
          aria-label={`${name} JupyterLab 열기, 새 탭`}
          disabled={primary.availability !== 'enabled'}
          onClick={() => onOpen(name)}
        >
          JupyterLab 열기
          {/* 새 탭 표시. 이름에 "새 탭"이 있어 읽지 않는다(037 SPEC "열기 버튼"). */}
          <span aria-hidden="true">↗</span>
        </Button>
      ) : (
        <Button
          variant="secondary"
          size={size}
          aria-label={`${name} 시작`}
          disabled={primary.availability !== 'enabled'}
          onClick={() => onStart(name)}
        >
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

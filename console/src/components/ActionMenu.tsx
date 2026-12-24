import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Button, type ButtonSize } from './Button';
import styles from './ActionMenu.module.css';

/** 메뉴 항목 하나. 꺼진 항목도 보이고 초점을 받지만 고를 수 없다(`aria-disabled`). */
export type ActionMenuItem = {
  key: string;
  label: string;
  /** 화면 읽기 이름(예: "lab1 삭제"). 없으면 `label`. */
  ariaLabel?: string;
  disabled: boolean;
  /** 위험한 동작(삭제)을 글자색으로도 구분한다. */
  danger?: boolean;
  onSelect: () => void;
};

export type ActionMenuProps = {
  /** 메뉴 버튼의 이름(예: "lab1 동작 더 보기"). */
  label: string;
  items: readonly ActionMenuItem[];
  /** 메뉴 버튼 요소를 받는 콜백 ref. 화면이 초점을 되돌릴 때 쓴다(SPEC "초점"). */
  buttonRef?: (element: HTMLButtonElement | null) => void;
  /** 버튼 안 내용(아이콘). 기본 `⋯`. 이름은 늘 `label`이다. */
  trigger?: ReactNode;
  /** 버튼 크기. 표는 `iconSm`(기본), 상단바는 `icon`. */
  buttonSize?: Extract<ButtonSize, 'iconSm' | 'icon'>;
  /**
   * 메뉴 상자 맨 위의 글자(계정 메뉴의 이메일). `role="menu"` 바깥이라 항목 이동에 끼지 않고, 눌러도 닫히지 않는다.
   * 메뉴를 열면 초점이 항목으로 가 읽히지 않으므로, 같은 글자를 `describedBy`로도 준다.
   */
  header?: ReactNode;
  /** 버튼의 `aria-describedby`(늘 있는 요소의 id). */
  describedBy?: string;
  /** 바깥 요소의 배치용 클래스(바깥 여백, 줄어들지 않기). */
  className?: string;
};

/** 메뉴와 버튼 사이 간격(px). `--space-1`과 같다. */
const GAP = 4;

/**
 * `⋯` 메뉴 버튼(026 SPEC "반응형·접근성 > `⋯` 메뉴"). 상단바 계정 메뉴도 이것이다(037 SPEC "계정 메뉴").
 * 위치를 잡는 상자 안에 머리(`header`)와 `role="menu"`를 둔다(`menu` 안에는 항목만).
 * 메뉴는 화면 기준 위치(`position: fixed`)에 띄워 표의 가로 스크롤 영역에 잘리지 않는다. 그 대신 스크롤·창 크기 변경에 닫는다(버튼과 떨어지지 않게).
 * - 열면 첫 켜진 항목, 모두 꺼졌으면 첫 항목에 초점. 위·아래 화살표(끝에서 돌아감), Home·End
 * - Esc는 닫고 버튼으로 초점. Tab·바깥 누르기는 닫기만 한다
 * - 항목을 고르면 닫고 버튼으로 초점을 준 뒤 `onSelect`를 부른다(그 안에서 초점을 다시 옮겨도 된다)
 * - 열린 동안 항목 구성이 바뀌면(폴링으로 항목이 사라짐) 닫는다. 켜짐만 바뀌면 그대로 둔다
 * - 열린 동안 버튼 자리가 1px 이상 바뀌면 닫는다(040 SPEC "`⋯` 메뉴"). 행은 `memo`라 위 행이 사라지거나 정렬로 옮겨져도
 *   다시 그려지지 않을 수 있어 매 프레임 잰다. 원인(정렬, 열 폭, 위쪽 알림)과 상관없이 닫는다
 */
export function ActionMenu({
  label,
  items,
  buttonRef,
  trigger = '⋯',
  buttonSize = 'iconSm',
  header,
  describedBy,
  className,
}: ActionMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  // 열 때 처음 초점을 줄 곳: 첫 항목 쪽(`first`) 또는 마지막(`last`, 위 화살표로 열었을 때).
  const openFromRef = useRef<'first' | 'last'>('first');
  const [position, setPosition] = useState<CSSProperties>({});
  const ownButtonRef = useRef<HTMLButtonElement | null>(null);
  // 위치를 잡는 바깥 상자(머리 + menu). 재기·바깥 누르기·자신의 스크롤·초점 판정이 모두 이것을 쓴다.
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const buttonId = useId();
  const menuId = useId();

  // 바깥 ref와 안쪽 ref를 함께 채운다.
  const setButton = useCallback(
    (element: HTMLButtonElement | null) => {
      ownButtonRef.current = element;
      buttonRef?.(element);
    },
    [buttonRef],
  );

  const close = useCallback((focusButton: boolean) => {
    setOpen(false);
    if (focusButton) ownButtonRef.current?.focus({ preventScroll: true });
  }, []);

  // 저절로 닫을 때(항목 구성·버튼 자리가 바뀜) 초점을 버튼으로 옮길지: 메뉴 안에 있었거나 본문으로 빠졌으면.
  const closeKeepingFocus = useCallback(() => {
    const active = document.activeElement;
    const focusLost =
      active === null ||
      active === document.body ||
      menuRef.current?.contains(active) === true;
    close(focusLost);
  }, [close]);

  // 열 때 잰 버튼 자리(화면 기준). 위치를 정하는 layout effect가 채운다.
  const anchorRef = useRef<{ top: number; left: number } | null>(null);

  const focusItem = (index: number): void => {
    itemRefs.current[index]?.focus({ preventScroll: true });
  };

  // 항목 구성(key 목록). 열린 동안 바뀌면(폴링으로 항목이 사라짐) 초점이 갈 곳을 잃으므로 닫는다.
  const itemKeys = items.map((item) => item.key).join('\n');
  const openedKeysRef = useRef(itemKeys);

  // 열릴 때 한 번만 정한다. 열린 동안 항목의 켜짐이 바뀌어도(폴링) 초점은 그대로 둔다.
  const focusFirstItem = useEffectEvent(() => {
    openedKeysRef.current = itemKeys;
    const enabled = items.map((item) => !item.disabled);
    const index =
      openFromRef.current === 'last'
        ? enabled.lastIndexOf(true)
        : enabled.indexOf(true);
    focusItem(index === -1 ? 0 : index);
  });

  // 열린 뒤 위치를 정하고 첫 초점을 준다. 아래 자리가 모자라면 버튼 위로 띄운다.
  useLayoutEffect(() => {
    if (!open) return;
    const button = ownButtonRef.current;
    const menu = menuRef.current;
    if (button === null || menu === null) return;
    const rect = button.getBoundingClientRect();
    anchorRef.current = { top: rect.top, left: rect.left };
    const menuHeight = menu.getBoundingClientRect().height;
    // 오른쪽 끝을 버튼에 맞춘다. 메뉴 버튼은 표의 마지막(오른쪽) 열이나 상단바 오른쪽 끝(계정)에 있어 왼쪽으로
    // 넘치지 않는다는 전제다.
    const right = Math.max(window.innerWidth - rect.right, 0);
    const fitsBelow = rect.bottom + GAP + menuHeight <= window.innerHeight;
    setPosition(
      fitsBelow || rect.top < menuHeight + GAP
        ? { top: rect.bottom + GAP, right }
        : { bottom: window.innerHeight - rect.top + GAP, right },
    );
    focusFirstItem();
  }, [open]);

  // 열린 동안 항목 구성이 바뀌면 닫는다. 초점이 메뉴 안에 있었거나 사라진 항목과 함께 빠졌으면 버튼으로.
  useEffect(() => {
    if (!open || itemKeys === openedKeysRef.current) return;
    closeKeepingFocus();
  }, [open, itemKeys, closeKeepingFocus]);

  // 열린 동안 매 프레임 버튼 자리를 열 때 자리와 비교해 바뀌면 닫는다. `open`에만 기대므로 위치를 정한 뒤
  // 다시 그려져도(`setPosition`) 기준을 다시 재거나 루프를 다시 시작하지 않는다.
  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const check = (): void => {
      const anchor = anchorRef.current;
      const button = ownButtonRef.current;
      if (anchor !== null && button !== null) {
        const rect = button.getBoundingClientRect();
        if (
          Math.abs(rect.top - anchor.top) >= 1 ||
          Math.abs(rect.left - anchor.left) >= 1
        ) {
          closeKeepingFocus();
          return;
        }
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [open, closeKeepingFocus]);

  // 열린 동안 바깥 누르기·스크롤·창 크기 변경에 닫는다.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (ownButtonRef.current?.contains(target)) return;
      close(false);
    };
    const onScrollOrResize = (event: Event): void => {
      // 메뉴 자신의 스크롤은 무시한다(항목이 많아 메뉴가 스크롤될 때).
      if (
        event.target instanceof Node &&
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      close(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, close]);

  const openMenu = (from: 'first' | 'last'): void => {
    openFromRef.current = from;
    setPosition({});
    setOpen(true);
  };

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (open) {
        focusItem(event.key === 'ArrowDown' ? 0 : items.length - 1);
      } else {
        openMenu(event.key === 'ArrowDown' ? 'first' : 'last');
      }
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const current = itemRefs.current.findIndex(
      (element) => element === document.activeElement,
    );
    const last = items.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItem(current >= last ? 0 : current + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItem(current <= 0 ? last : current - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusItem(0);
        break;
      case 'End':
        event.preventDefault();
        focusItem(last);
        break;
      case 'Escape':
        event.preventDefault();
        // 바깥(모달 등)의 Esc 처리로 번지지 않게 한다.
        event.stopPropagation();
        close(true);
        break;
      case 'Tab':
        // 초점 이동은 브라우저에 맡기고 닫기만 한다.
        close(false);
        break;
    }
  };

  const select = (item: ActionMenuItem): void => {
    if (item.disabled) return;
    close(true);
    item.onSelect();
  };

  return (
    <div className={className ? `${styles.root} ${className}` : styles.root}>
      <Button
        ref={setButton}
        id={buttonId}
        variant="ghost"
        size={buttonSize}
        aria-label={label}
        aria-describedby={describedBy}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openMenu('first'))}
        onKeyDown={onButtonKeyDown}
      >
        {trigger}
      </Button>
      {open && (
        <div ref={menuRef} className={styles.popup} style={position}>
          {header !== undefined && (
            // 머리를 눌러도 초점이 항목에 남게 한다(초점이 body로 가면 키보드로 닫거나 옮길 수 없다).
            <div
              className={styles.header}
              onMouseDown={(event) => event.preventDefault()}
            >
              {header}
            </div>
          )}
          <div
            id={menuId}
            role="menu"
            aria-labelledby={buttonId}
            className={styles.menu}
            onKeyDown={onMenuKeyDown}
          >
            {items.map((item, index) => (
              <button
                key={item.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                aria-label={item.ariaLabel}
                aria-disabled={item.disabled || undefined}
                className={
                  item.danger ? `${styles.item} ${styles.danger}` : styles.item
                }
                onClick={() => select(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

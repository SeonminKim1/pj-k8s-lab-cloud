import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import { placeBubble } from '../lib/bubblePlacement';
import { keyboardFocus } from './keyboardFocus';
import styles from './Tooltip.module.css';

export type TooltipProps = {
  /** 툴팁 글자. 보이기만 한다(화면 읽기는 대상이 같은 내용을 스스로 준다). */
  text: string;
  /** 대상 글자가 잘렸을 때만 연다(열 때 `scrollWidth > clientWidth`로 잰다). */
  onlyWhenTruncated?: boolean;
  /**
   * 대상 요소 하나. 상자 없는 감싸개(`display: contents`)가 마우스·초점 이벤트를 받고, 위치와 잘림은 이 요소로 잰다.
   * 대상 자체에 ref·핸들러를 붙이지 않는다(이름 링크는 렌더마다 ref를 다시 합친다).
   */
  children: ReactElement;
};

/** 대상·툴팁에서 나간 뒤 닫기까지(ms). 사이 간격을 건너 툴팁 위로 옮겨 가는 동안 닫지 않는다. */
const CLOSE_DELAY_MS = 100;

/** 지금 열린 툴팁(주인 표시와 닫는 함수). 한 번에 하나만 열린다. */
let openTooltip: { owner: object; close: () => void } | null = null;

/**
 * 마우스를 올리거나 키보드 초점을 두면 바로 뜨는 툴팁(049 SPEC "툴팁 공통 규칙"). 누르면 여는 설명(`InfoTip`)과 다르다.
 * - 글자는 보이기만 한다(`aria-hidden`). 대상의 이름이나 숨긴 글자가 같은 내용을 읽힌다
 * - 문서 끝(`document.body`)에 화면 기준 위치로 그린다. 표의 스크롤 영역에 잘리지 않고 링크 안에 들어가지 않는다
 * - 닫힘: 대상과 툴팁 밖으로 나간 뒤 100ms, 초점이 떠남, Esc, 스크롤·창 크기 변경. Esc로 닫으면 대상에서 나갔다
 *   다시 들어오거나 초점을 다시 받을 때까지 열지 않는다
 */
export function Tooltip({
  text,
  onlyWhenTruncated = false,
  children,
}: TooltipProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});
  const anchorRef = useRef<HTMLElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Esc로 닫은 뒤 다시 열지 않는 동안 true.
  const suppressedRef = useRef(false);

  const cancelClose = useCallback((): void => {
    if (closeTimerRef.current === null) return;
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  }, []);

  // 이 툴팁을 가리키는 표시(모듈의 "지금 열린 툴팁"과 비교한다). 렌더마다 같은 객체다.
  const [owner] = useState<object>(() => ({}));
  const closeNow = useCallback((): void => {
    cancelClose();
    setOpen(false);
    if (openTooltip?.owner === owner) openTooltip = null;
  }, [cancelClose, owner]);

  const scheduleClose = useCallback((): void => {
    cancelClose();
    closeTimerRef.current = setTimeout(closeNow, CLOSE_DELAY_MS);
  }, [cancelClose, closeNow]);

  const show = (element: HTMLElement): void => {
    if (suppressedRef.current) return;
    if (onlyWhenTruncated && element.scrollWidth <= element.clientWidth) return;
    cancelClose();
    if (openTooltip !== null && openTooltip.owner !== owner) {
      openTooltip.close();
    }
    openTooltip = { owner: owner, close: closeNow };
    anchorRef.current = element;
    if (!open) setPosition({});
    setOpen(true);
  };

  /** 감싸개 안의 대상 요소. */
  const targetOf = (wrapper: HTMLElement): HTMLElement | null =>
    wrapper.firstElementChild instanceof HTMLElement
      ? wrapper.firstElementChild
      : null;

  const onPointerEnter = (event: PointerEvent<HTMLSpanElement>): void => {
    // 손가락으로 누르면 링크 이동 등 본래 동작이 먼저다. 툴팁은 마우스·펜에서만 연다.
    if (event.pointerType === 'touch') return;
    const element = targetOf(event.currentTarget);
    if (element !== null) show(element);
  };
  const onPointerLeave = (): void => {
    suppressedRef.current = false;
    scheduleClose();
  };
  const onFocus = (event: FocusEvent<HTMLSpanElement>): void => {
    const element = targetOf(event.currentTarget);
    if (element === null || event.target !== element) return;
    if (!keyboardFocus.isVisible(element)) return;
    show(element);
  };
  const onBlur = (): void => {
    suppressedRef.current = false;
    scheduleClose();
  };

  // 그려진 뒤 대상 자리로 옮기고, 열린 동안 매 프레임 따라간다(폴링으로 행이 움직여도).
  const lastPlacementRef = useRef('');
  useLayoutEffect(() => {
    if (!open) return;
    const place = (): void => {
      const anchor = anchorRef.current;
      const bubble = bubbleRef.current;
      if (anchor === null || bubble === null) return;
      const box = bubble.getBoundingClientRect();
      const next = placeBubble({
        anchor: anchor.getBoundingClientRect(),
        bubble: { width: box.width, height: box.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      });
      const key = JSON.stringify(next);
      if (key === lastPlacementRef.current) return;
      lastPlacementRef.current = key;
      setPosition(next);
    };
    lastPlacementRef.current = '';
    place();
    let frame = requestAnimationFrame(function follow() {
      place();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, text]);

  // 열린 동안 Esc·스크롤·창 크기 변경에 닫는다.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      suppressedRef.current = true;
      closeNow();
      // 초점이 대상에 있을 때만 이 Esc는 툴팁 것이다. 메뉴·모달의 Esc는 가로채지 않는다.
      if (document.activeElement === anchorRef.current) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onScrollOrResize = (): void => closeNow();
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open, closeNow]);

  // 사라지면 예약을 지우고 "지금 열린 툴팁"에서 뺀다.
  useEffect(
    () => () => {
      cancelClose();
      if (openTooltip?.owner === owner) openTooltip = null;
    },
    [cancelClose, owner],
  );

  return (
    <>
      <span
        className={styles.target}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <span
            ref={bubbleRef}
            className={styles.bubble}
            style={position}
            aria-hidden="true"
            data-tooltip=""
            onPointerEnter={cancelClose}
            onPointerLeave={scheduleClose}
          >
            {text}
          </span>,
          document.body,
        )}
    </>
  );
}

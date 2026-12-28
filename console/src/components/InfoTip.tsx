import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';
import { Button } from './Button';
import { placeBubble } from '../lib/bubblePlacement';
import styles from './InfoTip.module.css';

/** 잠깐 열린 풍선: 버튼·풍선 밖으로 나간 뒤 닫기까지(052, `Tooltip`과 같은 값). 그 사이 풍선 위로 옮길 수 있다. */
const PEEK_CLOSE_DELAY_MS = 100;

export type InfoTipProps = {
  /** ⓘ 버튼의 이름(예: "lab1 실패 사유"). */
  label: string;
  /** 풍선 문장. 열린 동안 바뀌면 닫지 않고 바꾼다. */
  text: string;
  /**
   * 초점을 가진 채 사라질 때(언마운트) 부른다. 화면이 초점을 옮길 곳을 정한다(038 SPEC "초점").
   * 떼는 순간에는 버튼이 아직 문서에 있어 `document.activeElement`로 정확히 안다.
   */
  onRemovedWithFocus?: () => void;
  /**
   * 버튼 모양(049 SPEC "상태 칸의 사유"). 없으면 ⓘ 아이콘이다. 있으면 이 글자를 점선 밑줄로 보인다.
   * `className`은 글자 색(실패색 등)이다. 버튼 이름(`label`)은 이 글자를 포함해야 한다.
   */
  textTrigger?: { text: string; className?: string };
};

/**
 * 설명 풍선(toggletip, 038 SPEC "ⓘ 버튼과 풍선", 052 "설명 풍선 열기"). 열림은 둘이다.
 * - 잠깐 열림: 마우스(`pointerType` mouse)를 올리면 연다. 버튼·풍선 밖으로 나가고 100ms 안에 돌아오지 않으면,
 *   또는 Esc·스크롤·창 크기 변경에 닫는다. 초점을 옮기지 않고 읽히지 않는다(`role="status"` 밖, `aria-hidden`,
 *   `aria-expanded`는 false 그대로). 잠깐 열린 채 누르면 고정 열림이 된다
 * - 고정 열림: 누르기·Enter·Space·탭으로 연다. 아래 규칙대로 닫고, 마우스가 떠나도 남는다
 * - 초점은 버튼에 그대로 둔다(풍선 안에는 누를 것이 없다)
 * - 풍선은 늘 그려 둔 `role="status"` 영역 안에 그린다. 열 때는 영역이 빈 채로 두고 다음 틱에 문장을 채워,
 *   닫았다가 곧바로 다시 열어도 읽힌다. 문장이 들어오기 전에는 풍선을 그리지 않는다
 * - 화면 기준 위치(`position: fixed`)라 표의 가로 스크롤 영역에 잘리지 않는다. 그 대신 스크롤·창 크기 변경에 닫는다
 * - 닫힘: 버튼 다시 누르기, Esc(열린 동안 초점과 무관하게 받고 바깥으로 번지지 않게 막는다), 바깥 누르기, Tab
 */
export function InfoTip({
  label,
  text,
  onRemovedWithFocus,
  textTrigger,
}: InfoTipProps): ReactElement {
  const [open, setOpen] = useState(false);
  // 마우스를 올려 잠깐 연 상태(052). 고정 열림 풍선이 보이면 그쪽이 앞선다.
  const [peek, setPeek] = useState(false);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 읽어 주기 영역에 문장을 채웠는지. 열 때는 false로 두고 다음 틱에 true.
  const [filled, setFilled] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const regionId = useId();
  const shown = open && filled;
  // 고정 열림으로 바뀌는 동안(문장을 채우기 전 한 틱)에도 잠깐 열린 풍선을 남겨 깜빡이지 않게 한다.
  const peekShown = peek && !shown;
  const visible = shown || peekShown;

  const cancelPeekClose = (): void => {
    if (peekTimerRef.current !== null) clearTimeout(peekTimerRef.current);
    peekTimerRef.current = null;
  };

  const closePeek = (): void => {
    cancelPeekClose();
    setPeek(false);
  };

  const close = (): void => {
    closePeek();
    setOpen(false);
    setFilled(false);
  };

  useEffect(() => cancelPeekClose, []);

  // 마우스만 받는다. 터치 뒤 따라오는 가짜 마우스 이벤트는 `pointerType`이 touch라 열렸다 닫히지 않는다.
  const onPointerEnter = (event: ReactPointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    cancelPeekClose();
    if (!peek) setPosition({});
    setPeek(true);
  };

  const onPointerLeave = (event: ReactPointerEvent): void => {
    if (event.pointerType !== 'mouse' || !peek) return;
    cancelPeekClose();
    peekTimerRef.current = setTimeout(() => {
      peekTimerRef.current = null;
      setPeek(false);
    }, PEEK_CLOSE_DELAY_MS);
  };

  // 열면 다음 틱에 문장을 채운다. 그 전에 닫히거나 사라지면 취소한다.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setFilled(true), 0);
    return () => clearTimeout(timer);
  }, [open]);

  // 풍선이 그려진 뒤(문장이 들어간 높이로) 위치를 정한다. 문장이 바뀌면 다시 잰다.
  // 열린 동안에는 매 프레임 버튼 자리를 보고, 폴링으로 행이 움직이면 따라간다(화면 기준 위치라 저절로 따라가지 않는다).
  const lastPlacementRef = useRef('');
  useLayoutEffect(() => {
    if (!visible) return;
    const place = (): void => {
      const button = buttonRef.current;
      const bubble = bubbleRef.current;
      if (button === null || bubble === null) return;
      const box = bubble.getBoundingClientRect();
      // 높이를 묶어 둔 뒤에도 원래 높이로 판단한다(테두리 포함).
      const height = Math.max(
        box.height,
        bubble.scrollHeight + box.height - bubble.clientHeight,
      );
      const next = placeBubble({
        anchor: button.getBoundingClientRect(),
        bubble: { width: box.width, height },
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
  }, [visible, text]);

  // 열린 동안 Esc(초점과 무관)·바깥 누르기·스크롤·창 크기 변경에 닫는다. 잠깐 열림은 바깥 누르기를 보지 않는다
  // (누르는 곳은 마우스가 떠난 곳이라 이미 닫히는 중이다).
  const listening = open || peek;
  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      const ours =
        active === null ||
        active === document.body ||
        buttonRef.current?.contains(active) === true ||
        regionRef.current?.contains(active) === true;
      close();
      // 초점이 ⓘ에 있거나 어디에도 없으면(마우스로 연 Safari) 이 Esc는 풍선 것이다. 바깥(모달 등)으로 번지지 않게
      // capture 단계에서 막는다. 초점이 다른 컴포넌트에 있으면 그쪽 Esc 처리도 그대로 받게 둔다.
      if (ours) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onPointerDown = (event: PointerEvent): void => {
      if (!open) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (buttonRef.current?.contains(target)) return;
      if (regionRef.current?.contains(target)) return;
      close();
    };
    const onScrollOrResize = (event: Event): void => {
      // 높이를 묶은 풍선 안의 스크롤은 무시한다(잠깐 열린 풍선은 `role="status"` 밖에 있다).
      if (
        event.target instanceof Node &&
        (regionRef.current?.contains(event.target) === true ||
          bubbleRef.current?.contains(event.target) === true)
      ) {
        return;
      }
      close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [listening, open]);

  // 사라질 때 초점을 갖고 있었는지 알린다. 마지막으로 받은 콜백을 부른다.
  const onRemovedRef = useRef(onRemovedWithFocus);
  useLayoutEffect(() => {
    onRemovedRef.current = onRemovedWithFocus;
  });
  useLayoutEffect(() => {
    const button = buttonRef.current;
    return () => {
      if (button !== null && document.activeElement === button) {
        onRemovedRef.current?.();
      }
    };
  }, []);

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    // 초점 이동은 브라우저에 맡기고 닫기만 한다.
    if (event.key === 'Tab' && open) close();
  };

  // 두 버튼 모양이 함께 쓰는 속성.
  const buttonProps = {
    'aria-label': label,
    'aria-expanded': open,
    'aria-controls': open ? regionId : undefined,
    onClick: (): void => {
      if (open) {
        close();
      } else {
        // 잠깐 열린 풍선이 있으면 그 자리를 그대로 쓴다(채우기 전까지 그 풍선이 남는다).
        cancelPeekClose();
        if (!peek) setPosition({});
        setOpen(true);
      }
    },
    onKeyDown: onButtonKeyDown,
    onPointerEnter,
    onPointerLeave,
  };

  return (
    <span className={styles.root}>
      {textTrigger === undefined ? (
        <Button ref={buttonRef} variant="ghost" size="iconSm" {...buttonProps}>
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 7.25v4" />
            <circle cx="8" cy="4.75" r="0.5" fill="currentColor" />
          </svg>
        </Button>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          className={
            textTrigger.className === undefined
              ? styles.textButton
              : `${styles.textButton} ${textTrigger.className}`
          }
          {...buttonProps}
        >
          {textTrigger.text}
        </button>
      )}
      <span id={regionId} ref={regionRef} role="status">
        {shown && (
          <span ref={bubbleRef} className={styles.bubble} style={position}>
            {text}
          </span>
        )}
      </span>
      {/* 잠깐 열린 풍선: 보이기만 한다(읽기는 고정 열림의 `role="status"`가 맡는다). 위로 옮겨도 남는다. */}
      {peekShown && (
        <span
          ref={bubbleRef}
          className={styles.bubble}
          style={position}
          aria-hidden="true"
          data-peek=""
          onPointerEnter={onPointerEnter}
          onPointerLeave={onPointerLeave}
        >
          {text}
        </span>
      )}
    </span>
  );
}

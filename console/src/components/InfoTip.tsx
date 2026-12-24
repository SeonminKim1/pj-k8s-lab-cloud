import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { Button } from './Button';
import styles from './InfoTip.module.css';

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
};

/** 풍선과 버튼 사이 간격(px). `--space-1`과 같다. */
const GAP = 4;
/** 풍선과 화면 끝 사이 최소 여백(px). `--space-2`와 같다. */
const EDGE = 8;

/**
 * 누르면 여는 설명 풍선(toggletip, 038 SPEC "ⓘ 버튼과 풍선"). 마우스 올리기에는 반응하지 않는다.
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
}: InfoTipProps): ReactElement {
  const [open, setOpen] = useState(false);
  // 읽어 주기 영역에 문장을 채웠는지. 열 때는 false로 두고 다음 틱에 true.
  const [filled, setFilled] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLSpanElement>(null);
  const regionId = useId();
  const shown = open && filled;

  const close = (): void => {
    setOpen(false);
    setFilled(false);
  };

  // 열면 다음 틱에 문장을 채운다. 그 전에 닫히거나 사라지면 취소한다.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setFilled(true), 0);
    return () => clearTimeout(timer);
  }, [open]);

  // 풍선이 그려진 뒤(문장이 들어간 높이로) 위치를 정한다. 문장이 바뀌면 다시 잰다.
  useLayoutEffect(() => {
    if (!shown) return;
    const button = buttonRef.current;
    const bubble = bubbleRef.current;
    if (button === null || bubble === null) return;
    const rect = button.getBoundingClientRect();
    const box = bubble.getBoundingClientRect();
    // 왼쪽 끝을 버튼에 맞추고, 오른쪽이 모자라면 화면 오른쪽 끝에서 EDGE 안쪽에 맞춘다.
    const left = Math.max(
      Math.min(rect.left, window.innerWidth - EDGE - box.width),
      EDGE,
    );
    const fitsBelow = rect.bottom + GAP + box.height <= window.innerHeight;
    setPosition(
      fitsBelow || rect.top < box.height + GAP
        ? { top: rect.bottom + GAP, left }
        : { bottom: window.innerHeight - rect.top + GAP, left },
    );
  }, [shown, text]);

  // 열린 동안 Esc(초점과 무관)·바깥 누르기·스크롤·창 크기 변경에 닫는다.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      // 바깥(모달 등)의 Esc 처리로 번지지 않게 한다. capture 단계라 그보다 먼저 받는다.
      event.stopPropagation();
      close();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (buttonRef.current?.contains(target)) return;
      if (regionRef.current?.contains(target)) return;
      close();
    };
    const onScrollOrResize = (): void => close();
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
  }, [open]);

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

  return (
    <span className={styles.root}>
      <Button
        ref={buttonRef}
        variant="ghost"
        size="iconSm"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? regionId : undefined}
        onClick={() => {
          if (open) {
            close();
          } else {
            setPosition({});
            setOpen(true);
          }
        }}
        onKeyDown={onButtonKeyDown}
      >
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
      <span id={regionId} ref={regionRef} role="status">
        {shown && (
          <span ref={bubbleRef} className={styles.bubble} style={position}>
            {text}
          </span>
        )}
      </span>
    </span>
  );
}

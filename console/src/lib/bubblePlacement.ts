/** 풍선과 대상 사이 간격(px). `--space-1`과 같다. */
export const BUBBLE_GAP = 4;
/** 풍선과 화면 끝 사이 최소 여백(px). `--space-2`와 같다. */
export const BUBBLE_EDGE = 8;

/** 대상 상자(화면 기준, `getBoundingClientRect`의 값). */
export type AnchorBox = {
  top: number;
  bottom: number;
  left: number;
};

/** 풍선 위치(`position: fixed`의 값). 위·아래 중 하나만 있다. */
export type BubblePosition = {
  left: number;
  top?: number;
  bottom?: number;
  /** 위·아래 어디에도 다 들어가지 않을 때 묶는 높이(안에서 스크롤). */
  maxHeight?: number;
};

/** `placeBubble`의 입력. 창 크기도 받는다(lib은 `window`를 읽지 않는다). */
export type PlaceBubbleInput = {
  anchor: AnchorBox;
  bubble: { width: number; height: number };
  viewport: { width: number; height: number };
};

/**
 * 풍선 위치(038 `InfoTip`, 049 `Tooltip`). 왼쪽 끝을 대상에 맞추고 오른쪽이 모자라면 화면 오른쪽 끝에서
 * 여백 안쪽에 맞춘다. 아래에 들어가면 아래, 아니면 위. 어느 쪽에도 안 들어가면(낮은 화면) 자리가 넓은 쪽에
 * 높이를 묶어 둔다.
 */
export function placeBubble({
  anchor,
  bubble,
  viewport,
}: PlaceBubbleInput): BubblePosition {
  const left = Math.max(
    Math.min(anchor.left, viewport.width - BUBBLE_EDGE - bubble.width),
    BUBBLE_EDGE,
  );
  const below = viewport.height - anchor.bottom - BUBBLE_GAP;
  const above = anchor.top - BUBBLE_GAP;
  const top = anchor.bottom + BUBBLE_GAP;
  const bottom = viewport.height - anchor.top + BUBBLE_GAP;
  if (bubble.height <= below) return { top, left };
  if (bubble.height <= above) return { bottom, left };
  return below >= above
    ? { top, left, maxHeight: Math.max(below - BUBBLE_EDGE, 0) }
    : { bottom, left, maxHeight: Math.max(above - BUBBLE_EDGE, 0) };
}

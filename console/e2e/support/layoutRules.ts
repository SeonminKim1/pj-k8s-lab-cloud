// 겹침 검사의 판정(docs/030-component-e2e-smoke/spec.md "테스트 2"). 브라우저 API를 쓰지 않는 순수 함수다.
// 페이지에서 상자를 재는 것은 layoutProbe.ts가 하고, 여기는 잰 값만 받아 어긋난 곳을 문장으로 돌려준다.

/** 화면 좌표의 상자(getBoundingClientRect와 같은 값). */
export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** 이름을 붙인 상자. 실패 문장에 이름이 들어간다. */
export type LabeledBox = {
  label: string;
  box: Box;
};

/** 표의 칸 하나: 칸 상자와 그 안의 내용(글자 영역, 배지·버튼) 상자. */
export type CellMeasure = LabeledBox & {
  contents: readonly LabeledBox[];
};

/** 소수 픽셀 반올림을 받아들이는 폭(px). */
export const TOLERANCE_PX = 1;

/** 폭이나 높이가 0 이하인 상자(그려지지 않은 텍스트 노드 등). 판정에서 뺀다. */
export function isEmptyBox(box: Box): boolean {
  return box.width <= 0 || box.height <= 0;
}

/** 두 상자가 가로·세로 모두 허용 폭보다 많이 겹치면 참. 맞닿기만 한 것은 겹침이 아니다. */
export function isOverlapping(a: Box, b: Box): boolean {
  if (isEmptyBox(a) || isEmptyBox(b)) return false;
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY =
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return overlapX > TOLERANCE_PX && overlapY > TOLERANCE_PX;
}

/** `inner`가 허용 폭 안에서 `outer` 안에 있으면 참. 빈 상자는 어디든 들어간다고 본다. */
export function isInside(outer: Box, inner: Box): boolean {
  if (isEmptyBox(inner)) return true;
  return (
    inner.x >= outer.x - TOLERANCE_PX &&
    inner.y >= outer.y - TOLERANCE_PX &&
    inner.x + inner.width <= outer.x + outer.width + TOLERANCE_PX &&
    inner.y + inner.height <= outer.y + outer.height + TOLERANCE_PX
  );
}

/** 페이지 가로 넘침: 문서 폭이 창 폭보다 허용 폭 넘게 크면 문장 하나. */
export function findPageOverflow({
  scrollWidth,
  viewportWidth,
}: {
  scrollWidth: number;
  viewportWidth: number;
}): string[] {
  return scrollWidth > viewportWidth + TOLERANCE_PX
    ? [
        `페이지가 가로로 넘친다: 문서 폭 ${scrollWidth}px > 창 폭 ${viewportWidth}px`,
      ]
    : [];
}

/** 모든 쌍 중 겹치는 쌍. */
export function findOverlaps(items: readonly LabeledBox[]): string[] {
  const problems: string[] = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (isOverlapping(items[i].box, items[j].box)) {
        problems.push(`겹친다: ${items[i].label} | ${items[j].label}`);
      }
    }
  }
  return problems;
}

/** `container` 밖으로 나간 항목. */
export function findEscapes(
  container: LabeledBox,
  items: readonly LabeledBox[],
): string[] {
  return items
    .filter((item) => !isInside(container.box, item.box))
    .map((item) => `밖으로 나간다: ${item.label} (기준: ${container.label})`);
}

/** 표의 한 행: 이웃한 칸끼리의 겹침과, 칸마다 내용이 칸 밖으로 나간 것. */
export function findRowProblems(cells: readonly CellMeasure[]): string[] {
  const problems: string[] = [];
  for (let i = 0; i + 1 < cells.length; i += 1) {
    if (isOverlapping(cells[i].box, cells[i + 1].box)) {
      problems.push(`겹친다: ${cells[i].label} | ${cells[i + 1].label}`);
    }
  }
  for (const cell of cells) {
    problems.push(...findEscapes(cell, cell.contents));
  }
  return problems;
}

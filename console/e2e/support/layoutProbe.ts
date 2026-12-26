import type { Page } from '@playwright/test';
import type { Box, CellMeasure, LabeledBox } from './layoutRules.ts';

// 페이지에서 상자를 재 온다(docs/030-component-e2e-smoke/spec.md "테스트 2"). 판정은 layoutRules.ts가 한다.
// page.evaluate 콜백은 브라우저에서 돌아 바깥 함수를 부를 수 없으므로, 재는 도우미를 콜백 안에 둔다.

/** 문서 폭과 창 폭. */
export async function measurePageWidth(
  page: Page,
): Promise<{ scrollWidth: number; viewportWidth: number }> {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
}

/**
 * 목록 표의 행마다 칸 상자와 칸 안 내용(텍스트 노드 글자 영역, 버튼·아이콘) 상자.
 * 첫 열(sticky)이 다른 칸을 덮는 것은 정상이므로 표 스크롤을 맨 왼쪽에 두고 잰다.
 */
export async function measureTableRows(
  page: Page,
  regionName: string,
): Promise<CellMeasure[][]> {
  return page.evaluate((name) => {
    const toBox = (rect: DOMRect): Box => ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
    // 글자를 잘라 내는 가장 가까운 조상(칸 안). 말줄임한 이름·화면 읽기용 숨긴 글자는 글자 영역이 잘린 부분까지
    // 넓어 늘 "칸 밖"으로 잡히므로, 그 조상의 상자로 잰다(049). 보이는 글자는 그 상자 밖으로 나가지 않는다.
    const clipperOf = (node: Node, cell: Element): Element | null => {
      for (
        let element = node.parentElement;
        element !== null && element !== cell;
        element = element.parentElement
      ) {
        const style = getComputedStyle(element);
        if (style.overflowX !== 'visible' || style.clipPath !== 'none') {
          return element;
        }
      }
      return null;
    };
    const contentsOf = (cell: Element): LabeledBox[] => {
      const found: LabeledBox[] = [];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.textContent ?? '').trim();
        if (text === '') continue;
        const clipper = clipperOf(node, cell);
        if (clipper !== null) {
          found.push({
            label: `잘린 글자 "${text.slice(0, 20)}"`,
            box: toBox(clipper.getBoundingClientRect()),
          });
          continue;
        }
        const range = document.createRange();
        range.selectNodeContents(node);
        found.push({
          label: `글자 "${text.slice(0, 20)}"`,
          box: toBox(range.getBoundingClientRect()),
        });
      }
      for (const element of cell.querySelectorAll('button, svg')) {
        const label =
          element.getAttribute('aria-label') ?? element.tagName.toLowerCase();
        found.push({
          label: `요소 "${label}"`,
          box: toBox(element.getBoundingClientRect()),
        });
      }
      return found;
    };

    const region = document.querySelector(
      `[role="region"][aria-label="${name}"]`,
    );
    if (region === null) return [];
    region.scrollLeft = 0;
    const headers = [...region.querySelectorAll('thead th')].map(
      (th) => th.textContent?.trim() ?? '',
    );
    return [...region.querySelectorAll('tbody tr')].map((row) => {
      const rowName = row.getAttribute('data-row-name') ?? '?';
      return [...row.children].map((cell, index) => ({
        label: `${rowName.slice(0, 8)}… ${headers[index] ?? index} 칸`,
        box: toBox(cell.getBoundingClientRect()),
        contents: contentsOf(cell),
      }));
    });
  }, regionName);
}

/**
 * 상세 화면 머리: 제목 글자 영역, 머리 동작 영역의 글자(배지)·버튼 상자, 실패 사유 글자와 그 부모 상자, 창 상자.
 * 제목 `h1`은 요소 상자가 아니라 글자 영역을 잰다. 줄바꿈 규칙이 빠지면 글자만 요소 밖으로 넘치고 요소 상자는
 * 그대로라, 글자 영역이어야 넘침이 잡힌다(360px 상세 제목 버그, docs/design-notes.md 32.1).
 */
export async function measureDetailHeader(
  page: Page,
  failureText: string,
): Promise<{
  title: LabeledBox;
  actions: LabeledBox[];
  failure: LabeledBox | null;
  failureParent: LabeledBox | null;
  viewport: LabeledBox;
}> {
  return page.evaluate((expectedFailure) => {
    const toBox = (rect: DOMRect): Box => ({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
    const textBox = (node: Node): Box => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return toBox(range.getBoundingClientRect());
    };
    const h1 = document.querySelector('main h1');
    if (h1 === null) throw new Error('상세 화면 제목(h1)이 없다');
    // PageHeader: h1 다음 형제가 동작 영역(배지·버튼)이다.
    const actionArea = h1.nextElementSibling;
    const actions: LabeledBox[] = [];
    if (actionArea !== null) {
      const walker = document.createTreeWalker(
        actionArea,
        NodeFilter.SHOW_TEXT,
      );
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.textContent ?? '').trim();
        // 버튼 안 글자는 버튼 상자로 잰다(글자와 그 버튼을 겹침으로 세지 않게).
        if (text !== '' && node.parentElement?.closest('button') == null) {
          actions.push({ label: `머리 글자 "${text}"`, box: textBox(node) });
        }
      }
      for (const button of actionArea.querySelectorAll('button')) {
        actions.push({
          label: `머리 버튼 "${button.getAttribute('aria-label') ?? button.textContent?.trim() ?? ''}"`,
          box: toBox(button.getBoundingClientRect()),
        });
      }
    }
    const failureElement = [...document.querySelectorAll('main p')].find(
      (p) => p.textContent?.trim() === expectedFailure,
    );
    const parent = failureElement?.parentElement ?? null;
    return {
      title: { label: '제목 글자', box: textBox(h1) },
      actions,
      failure:
        failureElement === undefined
          ? null
          : { label: '실패 사유 글자', box: textBox(failureElement) },
      failureParent:
        parent === null
          ? null
          : {
              label: '실패 사유의 부모',
              box: toBox(parent.getBoundingClientRect()),
            },
      viewport: {
        label: '창',
        box: { x: 0, y: 0, width: window.innerWidth, height: 1e9 },
      },
    };
  }, failureText);
}

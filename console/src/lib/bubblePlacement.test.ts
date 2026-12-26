import { describe, expect, it } from 'vitest';
import { placeBubble } from './bubblePlacement';

const viewport = { width: 400, height: 600 };

describe('placeBubble', () => {
  it('아래에 들어가면 대상 아래 4px, 왼쪽 끝은 대상에 맞춘다', () => {
    expect(
      placeBubble({
        anchor: { top: 100, bottom: 130, left: 50 },
        bubble: { width: 200, height: 80 },
        viewport,
      }),
    ).toEqual({ top: 134, left: 50 });
  });

  it('아래가 모자라고 위에 들어가면 위에 둔다(bottom 기준)', () => {
    expect(
      placeBubble({
        anchor: { top: 500, bottom: 530, left: 50 },
        bubble: { width: 200, height: 100 },
        viewport,
      }),
    ).toEqual({ bottom: 104, left: 50 });
  });

  it('위·아래 모두 모자라면 넓은 쪽에 높이를 묶는다', () => {
    expect(
      placeBubble({
        anchor: { top: 200, bottom: 230, left: 50 },
        bubble: { width: 200, height: 500 },
        viewport,
      }),
    ).toEqual({ top: 234, left: 50, maxHeight: 358 });
    expect(
      placeBubble({
        anchor: { top: 400, bottom: 430, left: 50 },
        bubble: { width: 200, height: 500 },
        viewport,
      }),
    ).toEqual({ bottom: 204, left: 50, maxHeight: 388 });
  });

  it('오른쪽이 모자라면 화면 오른쪽 끝에서 8px 안쪽에 맞춘다', () => {
    expect(
      placeBubble({
        anchor: { top: 100, bottom: 130, left: 300 },
        bubble: { width: 200, height: 80 },
        viewport,
      }).left,
    ).toBe(192);
  });

  it('풍선이 화면보다 넓어도 왼쪽 여백 8px은 지킨다', () => {
    expect(
      placeBubble({
        anchor: { top: 100, bottom: 130, left: 0 },
        bubble: { width: 500, height: 80 },
        viewport,
      }).left,
    ).toBe(8);
  });
});

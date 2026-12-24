import { describe, expect, it } from 'vitest';
import {
  findEscapes,
  findOverlaps,
  findPageOverflow,
  findRowProblems,
  isEmptyBox,
  isInside,
  isOverlapping,
  type Box,
} from './layoutRules.ts';

const box = (x: number, y: number, width: number, height: number): Box => ({
  x,
  y,
  width,
  height,
});

describe('isOverlapping', () => {
  it('맞닿기만 한 상자는 겹침이 아니다', () => {
    expect(isOverlapping(box(0, 0, 100, 20), box(100, 0, 50, 20))).toBe(false);
  });

  it('1px 겹침은 반올림으로 보고 넘긴다', () => {
    expect(isOverlapping(box(0, 0, 100, 20), box(99, 0, 50, 20))).toBe(false);
  });

  it('1px 넘게 겹치면 겹침이다', () => {
    expect(isOverlapping(box(0, 0, 100, 20), box(98, 0, 50, 20))).toBe(true);
  });

  it('가로로만 겹치고 세로로 떨어져 있으면 겹침이 아니다', () => {
    expect(isOverlapping(box(0, 0, 100, 20), box(10, 20, 50, 20))).toBe(false);
  });

  it('한 상자가 다른 상자를 덮으면 겹침이다', () => {
    expect(isOverlapping(box(0, 0, 100, 100), box(10, 10, 5, 5))).toBe(true);
  });

  it('빈 상자는 겹치지 않는다', () => {
    expect(isOverlapping(box(0, 0, 100, 20), box(10, 0, 0, 20))).toBe(false);
  });
});

describe('isEmptyBox', () => {
  it('폭이나 높이가 0이면 빈 상자다', () => {
    expect(isEmptyBox(box(5, 5, 0, 10))).toBe(true);
    expect(isEmptyBox(box(5, 5, 10, 0))).toBe(true);
    expect(isEmptyBox(box(5, 5, 1, 1))).toBe(false);
  });
});

describe('isInside', () => {
  const cell = box(0, 0, 140, 40);

  it('안에 있으면 참', () => {
    expect(isInside(cell, box(8, 8, 120, 20))).toBe(true);
  });

  it('1px 넘침은 넘긴다', () => {
    expect(isInside(cell, box(8, 8, 133, 20))).toBe(true);
  });

  it('오른쪽으로 1px 넘게 나가면 거짓(PR #42: 글자가 옆 칸으로 넘침)', () => {
    expect(isInside(cell, box(8, 8, 300, 20))).toBe(false);
  });

  it('위·왼쪽으로 나가도 거짓', () => {
    expect(isInside(cell, box(-5, 8, 20, 20))).toBe(false);
    expect(isInside(cell, box(8, -5, 20, 20))).toBe(false);
  });

  it('빈 상자는 어디 있든 참', () => {
    expect(isInside(cell, box(500, 500, 0, 0))).toBe(true);
  });
});

describe('findPageOverflow', () => {
  it('문서 폭이 창 폭 이하이면 문제없음', () => {
    expect(findPageOverflow({ scrollWidth: 361, viewportWidth: 360 })).toEqual(
      [],
    );
  });

  it('창 폭을 넘으면 문장 하나', () => {
    expect(
      findPageOverflow({ scrollWidth: 420, viewportWidth: 360 }),
    ).toHaveLength(1);
  });
});

describe('findOverlaps', () => {
  it('겹친 쌍만 이름으로 알린다', () => {
    const problems = findOverlaps([
      { label: '제목', box: box(0, 0, 200, 30) },
      { label: '중지 버튼', box: box(150, 0, 60, 30) },
      { label: '삭제 버튼', box: box(220, 0, 60, 30) },
    ]);
    expect(problems).toEqual(['겹친다: 제목 | 중지 버튼']);
  });
});

describe('findEscapes', () => {
  it('밖으로 나간 항목만 알린다', () => {
    const problems = findEscapes({ label: '본문', box: box(0, 0, 360, 100) }, [
      { label: '사유', box: box(16, 10, 300, 20) },
      { label: '긴 사유', box: box(16, 40, 400, 20) },
    ]);
    expect(problems).toEqual(['밖으로 나간다: 긴 사유 (기준: 본문)']);
  });
});

describe('findRowProblems', () => {
  it('정상 행은 문제없음', () => {
    expect(
      findRowProblems([
        {
          label: '이름 칸',
          box: box(0, 0, 140, 60),
          contents: [{ label: '이름 글자', box: box(8, 8, 120, 40) }],
        },
        {
          label: '상태 칸',
          box: box(140, 0, 80, 60),
          contents: [{ label: '상태 배지', box: box(148, 8, 60, 20) }],
        },
      ]),
    ).toEqual([]);
  });

  it('글자가 옆 칸으로 넘치면 칸 밖으로 나간 것으로 잡는다(칸끼리는 겹치지 않아도)', () => {
    const problems = findRowProblems([
      {
        label: '이름 칸',
        box: box(0, 0, 140, 40),
        contents: [{ label: '실패 사유 글자', box: box(8, 8, 330, 20) }],
      },
      { label: '상태 칸', box: box(140, 0, 80, 40), contents: [] },
    ]);
    expect(problems).toEqual(['밖으로 나간다: 실패 사유 글자 (기준: 이름 칸)']);
  });

  it('이웃한 칸이 겹치면 잡는다', () => {
    const problems = findRowProblems([
      { label: '이름 칸', box: box(0, 0, 160, 40), contents: [] },
      { label: '상태 칸', box: box(140, 0, 80, 40), contents: [] },
    ]);
    expect(problems).toEqual(['겹친다: 이름 칸 | 상태 칸']);
  });
});

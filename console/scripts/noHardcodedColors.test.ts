import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * 색은 `src/styles/tokens.css`의 디자인 값(`var(--color-…)`)으로만 쓴다(024 SPEC "디자인 값").
 * `src/` 아래 `.css`·`.tsx`에서 색을 직접 적은 곳을 찾는다. vitest는 `.css?raw`를 빈 문자열로 바꾸므로
 * `node:fs`로 직접 읽는다.
 */

// 테스트 환경이 jsdom이라 `import.meta.url`이 file URL이 아니다. 파일 위치는 `import.meta.dirname`으로 잡는다.
const SRC_DIR = join(import.meta.dirname, '..', 'src');
const TOKENS_FILE = join('styles', 'tokens.css');

/** CSS 기본 이름 색(`transparent`·`currentColor`는 색 값이 아니라 허용). */
const NAMED_COLORS = [
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
];

const HEX = /#[0-9a-f]{3,8}\b/gi;
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
// 앞이 이름 글자·`-`·`.`·`#`, 뒤가 이름 글자·`-`가 아닐 때만(`white-space`, `var(--color-red)`, 선택자 `:hover .green` 안은 제외).
const NAMED = new RegExp(
  `(?<![\\w.#-])(?:${NAMED_COLORS.join('|')})(?![\\w-])`,
  'gi',
);
// CSS 선언의 값 부분(`속성: 값;`). 이름 색은 값 자리에서만 찾는다(선택자·class 이름 제외).
const DECLARATION_VALUE = /[\w-]+\s*:([^;{}]*)/g;

/** 주석을 지운다(설명에 적은 색 이름·코드는 검사하지 않는다). */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 검사할 파일: `src/` 아래 `.css`·`.tsx`. 테스트 파일과 `tokens.css`는 뺀다. */
function listTargetFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listTargetFiles(path);
    const rel = relative(SRC_DIR, path);
    if (rel === TOKENS_FILE || /\.test\.tsx?$/.test(rel)) return [];
    return /\.(css|tsx)$/.test(rel) ? [path] : [];
  });
}

/** 한 파일의 내용에서 직접 적은 색 값을 찾는다. */
export function findHardcodedColors(
  text: string,
  kind: 'css' | 'tsx',
): string[] {
  const code = stripComments(text);
  const found = [
    ...(code.match(HEX) ?? []),
    ...(code.match(COLOR_FUNCTION) ?? []),
  ];
  if (kind === 'css') {
    for (const [, value] of code.matchAll(DECLARATION_VALUE)) {
      found.push(...(value.match(NAMED) ?? []));
    }
  }
  return found;
}

describe('색을 직접 적지 않는다', () => {
  const files = listTargetFiles(SRC_DIR);

  it('검사할 파일을 읽는다(아무것도 보지 않고 통과하지 않게)', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((file) => file.endsWith('.css'))).toBe(true);
    expect(files.some((file) => file.endsWith('.tsx'))).toBe(true);
    const empty = files
      .filter((file) => readFileSync(file, 'utf8').trim() === '')
      .map((file) => relative(SRC_DIR, file));
    expect(empty).toEqual([]);
  });

  it('`src/`의 CSS·TSX에 색 값이 없다(tokens.css의 디자인 값을 쓴다)', () => {
    const violations = files.flatMap((file) => {
      const kind = file.endsWith('.css') ? 'css' : 'tsx';
      const colors = findHardcodedColors(readFileSync(file, 'utf8'), kind);
      return colors.map((color) => `${relative(SRC_DIR, file)}: ${color}`);
    });
    expect(violations).toEqual([]);
  });

  it('검사기가 색 값을 찾고 색이 아닌 것은 넘긴다', () => {
    expect(findHardcodedColors('.a { color: #fff; }', 'css')).toEqual(['#fff']);
    expect(findHardcodedColors('.a { color: White; }', 'css')).toEqual([
      'White',
    ]);
    expect(
      findHardcodedColors('.a { box-shadow: 0 1px rgb(0 0 0 / 5%); }', 'css'),
    ).toEqual(['rgb(']);
    expect(findHardcodedColors('<Bar fill="#2f6fed" />', 'tsx')).toEqual([
      '#2f6fed',
    ]);
    expect(
      findHardcodedColors(
        '.row:hover .green, .white { white-space: nowrap; color: var(--color-red); background: transparent; } /* #fff */',
        'css',
      ),
    ).toEqual([]);
  });
});

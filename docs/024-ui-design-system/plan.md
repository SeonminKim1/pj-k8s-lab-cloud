# PLAN: ui-design-system

## 설계 결정
| 결정 | 근거 | 버린 대안 |
|---|---|---|
| **디자인 값은 CSS 변수 파일 하나**(`src/styles/tokens.css`, `:root`)에 둔다. `main.tsx`가 글꼴 CSS → `tokens.css` → `index.css` 순서로 import한다 | CSS Modules가 그대로 `var(--…)`로 쓴다. 빌드 도구·런타임 비용이 없다 | TS 상수 + CSS-in-JS: 스타일링 방식(CSS Modules)을 바꾸게 된다. Sass 변수: 의존성이 늘고 런타임에 바꿀 수 없다(다크 모드를 나중에 더하기 어렵다) |
| **색을 직접 적은 곳은 테스트로 막는다**(`scripts/noHardcodedColors.test.ts`). `node:fs`로 `src/` 아래 `.css`·`.tsx`(테스트 파일 `*.test.tsx`와 `tokens.css` 제외)를 읽어 `#16진수`·`rgba?(`·`hsla?(`, CSS의 이름 색(`white`, `black`, `red` 같은 CSS 기본 이름 목록을 속성 값 위치에서)을 찾으면 파일과 값을 보이며 실패한다. 읽은 파일이 0개이거나 빈 파일만 읽었으면 실패한다(검사가 아무것도 보지 않고 통과하는 것을 막는다) | SPEC "디자인 값"의 규칙을 `npm test`가 지킨다. `scripts/`는 `tsconfig.node.json`이 node 타입으로 검사하고 vitest `include`에 이미 있다. vitest는 CSS 처리를 끈 기본 설정에서 `.css?raw`를 빈 문자열로 바꾸므로(리뷰에서 vitest 소스로 확인) `import.meta.glob` + `?raw`는 CSS를 보지 못한다 | `import.meta.glob` + `?raw`: 위 이유로 CSS가 비어 늘 통과한다. stylelint: 새 도구와 설정이 늘고 `.tsx`를 보지 못한다 |
| **차트 색은 CSS가 칠한다**. `Bar`·`CartesianGrid`·툴팁 cursor에 `className`을 주고 `UsageDailyChart.module.css`에서 `fill`·`stroke`를 `var(--…)`로 준다. TSX의 색 props는 지운다 | SVG 표현 속성(`fill="…"`)보다 CSS가 우선한다. 표현 속성 안의 `var()`는 브라우저마다 지원을 따로 확인해야 하므로 쓰지 않는다 | `fill="var(--color-brand)"` props: 위 확인 비용. JS로 `getComputedStyle` 읽기: 렌더마다 읽고 테스트가 복잡해진다 |
| **Button은 네이티브 `<button>` props를 그대로 받는다**(`ComponentPropsWithRef<'button'>` + `variant`·`size`·`block`). `type` 기본값 `button`. `className`은 뒤에 이어 붙인다(바깥 여백 같은 배치만) | 기존 버튼의 `ref`(만들기 버튼 초점), `aria-label`, `disabled`, `onClick`을 고치지 않고 옮긴다. React 19라 `ref`가 일반 prop이다 | 자체 props만 받기(`label`, `onPress`): 버튼마다 접근성 속성을 다시 연결해야 하고 기존 테스트가 찾는 이름이 흔들린다 |
| **꺼짐 모양은 CSS 선택자 하나**(`:disabled, [aria-disabled='true']`) | `SubmitButton`의 `aria-disabled` 잠금(초점 유지)을 그대로 두고 모양만 같게 한다 | `disabled`로 통일: 019 SPEC의 초점 유지가 깨진다 |
| **`SubmitButton`은 `Button`(`primary`, `block`)을 감싼다**. 처리 중 문구·잠금·클릭 막기 코드는 그대로다. 자체 CSS는 없앤다(처리 중 커서도 Button의 꺼짐 모양 하나) | 동작 테스트(`useLoginForm`, 만들기)가 그대로 통과한다. 지금처럼 가로를 꽉 채운다. 커서를 덮으면 같은 우선순위 선택자끼리 CSS 묶음 순서에 기대게 된다 | `SubmitButton`을 없애고 Button에 `busy` prop: 제출 전용 동작이 공통 컴포넌트로 번진다 |
| **상태 배지의 도는 표시는 CSS 애니메이션**(빈 `span`, `aria-hidden`)이고 `@media (prefers-reduced-motion: reduce)`에서 `animation: none` | JS 타이머가 없어 탭 숨김·언마운트 정리가 필요 없다(스택 엣지 케이스) | SVG 아이콘 라이브러리: PRD 범위 제외 |
| **브랜드 표시는 인라인 SVG 컴포넌트**(`BrandMark`, `aria-hidden`, `currentColor`) | 색을 CSS 변수로 받고 외부 파일 요청이 없다 | 이미지 파일: 색을 CSS로 못 바꾼다 |
| **글꼴은 `pretendard` 패키지의 dynamic subset CSS**(`pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css`)를 `main.tsx`에서 import한다 | `unicode-range`로 나눈 woff2 약 90개를 Vite가 빌드 결과에 복사하고, 브라우저는 화면에 쓴 글자의 묶음만 받는다. 패키지 CSS에 `font-display: swap`이 이미 있다 | 전체 woff2 하나(약 2MB): 첫 로딩이 무겁다. 외부 CDN: PRD에서 버렸다 |

## 변경 파일

### `src/types/`, `src/errors/`, `src/data/`, `src/lib/`, `src/hooks/`
- 바꾸지 않는다. 모양만 바꾸는 기능이다(PRD "화면 동작은 바꾸지 않는다").

### `src/styles/` (새 폴더)
| 파일 | 변경 |
|---|---|
| `tokens.css` (새) | SPEC "디자인 값"의 변수 전부(`:root`) |

### `src/components/`
| 파일 | 변경 |
|---|---|
| `Button.tsx`·`Button.module.css` (새) | SPEC "Button". `variant` `primary`·`secondary`·`danger`·`ghost`, `size` `md`·`sm`, `block` |
| `Button.test.tsx` (새) | 이름으로 찾기, `type` 기본 `button`, `disabled`면 클릭이 안 됨, `ref`가 `<button>`을 가리킴 |
| `BrandMark.tsx` (새) | 플라스크 모양 SVG(`aria-hidden`) |
| `SubmitButton.tsx`·`.module.css` | `Button`을 감싼다. `.module.css`는 지운다 |
| `StatusBadge.tsx`·`.module.css` | 앞 표시 `span`(`aria-hidden`), SPEC 색 표, 움직임 줄이기 |
| `StatusBadge.test.tsx` (새) | 문구가 그대로 읽히고, 앞 표시가 화면 읽기에서 빠지는지(`aria-hidden`) |
| `TextField.module.css` | SPEC "입력칸" |
| `AppHeader.tsx`·`.module.css` | `BrandMark`, 버튼 2개를 `Button` `ghost` `sm`로 |
| `AuthLayout.tsx`·`.module.css` | `BrandMark`, 카드 모양 |
| `NoticeBar.tsx`·`.module.css` | 닫기를 `Button` `ghost` `sm`로, 색 |
| `FormAlert.module.css` | 색 |
| `WorkspaceCard.tsx`·`.module.css` | 버튼을 `Button`으로(열기 `primary`, 중지·시작 `secondary`, 삭제 `danger`, 모두 `sm`). 만든 시각 숫자 폭 맞춤 |
| `WorkspaceCreateDialog.tsx`·`.module.css` | 닫기 `ghost` `sm`, 취소·크기 다시 시도 `secondary`. 크기 라디오 카드 모양, 가격 숫자 폭 맞춤 |
| `UsageMonthNav.tsx`·`.module.css` | 버튼 3개를 `Button` `secondary` `sm`로 |
| `UsageDailyChart.tsx`·`.module.css` | 색 props를 지우고 `className` + CSS |
| `UsageSummary.module.css`, `UsageTable.module.css` | 색, 숫자 폭 맞춤 |
| `ErrorBoundary.tsx` | "다시 시도"를 `Button` `primary`로(문구 그대로) |

### `src/pages/`
| 파일 | 변경 |
|---|---|
| `WorkspaceListPage.tsx`·`.module.css` | 만들기 `primary`, 다시 시도 `secondary`. 제목 크기 |
| `UsagePage.tsx`·`.module.css` | 다시 시도 `secondary`, 색 |
| `ConsoleLayoutPage.module.css`, `authPage.module.css` | 색(링크는 `--color-brand`) |

### `src/main.tsx`, `src/index.css`
| 파일 | 변경 |
|---|---|
| `main.tsx` | 글꼴 CSS와 `tokens.css` import(`index.css`보다 먼저) |
| `index.css` | `body`: `--font-sans`, `--text-md`, `--color-text`, `--color-bg-soft` |

### `scripts/` (새 폴더)
| 파일 | 변경 |
|---|---|
| `noHardcodedColors.test.ts` (새) | 위 설계 결정의 검사 |

### 문서
| 파일 | 변경 |
|---|---|
| `console/CLAUDE.md` 고유 모듈 | 새 행: `styles/tokens.css`(색을 직접 적지 않는다, 새 색은 대비 확인), `Button`(버튼은 모두 이것), `scripts/noHardcodedColors.test.ts`. 고칠 행: `AppHeader`(지금 화면 링크가 "굵게·밑줄" → 굵게·브랜드 색·아래 2px 선) |
| `docs/design-notes.md` | 디자인 값과 색 검사, 대비 때문에 목업 색을 바꾼 것 |
| `docs/roadmap.md` | `ui-design-system` 체크 |

## 데이터 변경
- 없음. `localStorage` 키와 형식을 건드리지 않는다.

## 외부 의존성
| 패키지 | 쓰임 | 비고 |
|---|---|---|
| `pretendard` 1.3.x (`dependencies`) | 글꼴 | SIL OFL 1.1. 패키지는 크지만(약 98MB, 여러 형식 포함) 빌드에는 import한 dynamic subset woff2만 들어간다 |

## 리스크 / 확인할 것
- **기존 테스트가 고치지 않고 통과하는가**: 버튼을 `Button`으로 바꿔도 역할·이름이 같아야 한다. 하나라도 고쳐야 하면 동작이 바뀐 것이므로 멈추고 본다.
- **빌드 결과 크기**: 첫 조각 JS 크기가 늘지 않는지(글꼴은 CSS·woff2라 JS가 아니다), `dist`에 woff2가 어떻게 들어가는지 `npm run build` 출력으로 본다.
- **차트 CSS가 recharts 표현 속성을 이기는가**: 브라우저에서 막대·격자·hover 색을 확인한다(jsdom은 차트를 그리지 않는다).
- **14px 본문**: 360px 폭에서 머리글 줄바꿈과 카드 버튼 줄이 지금과 같은 규칙으로 내려가는지 본다.

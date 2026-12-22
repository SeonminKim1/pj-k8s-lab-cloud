# PLAN: ui-usage

## 설계 결정
| 결정 | 근거 | 버린 대안 |
|---|---|---|
| **차트는 recharts 3**(`BarChart`, `Bar`, `XAxis`, `YAxis`, `Tooltip`, `ResponsiveContainer`)으로 그린다 | 축·툴팁·반응형 크기·키보드 접근(`accessibilityLayer`)이 들어 있어 코드가 가장 적다(PRD 결정, 2026-12-22 결정) | visx: 막대 부분만 따지면 약 27KB로 작지만 배치·툴팁·초점 처리를 직접 조립해야 한다. 직접 SVG: PRD에서 버렸다 |
| **사용량 화면은 지연 로딩한다**: `App.tsx`가 `lazy(() => import('./pages/UsagePage'))`, `Suspense` fallback은 "불러오는 중…" | 막대 차트만 가져와도 recharts가 min+gzip 약 132KB다(실측, redux·immer 포함). 지금 콘솔 전체(약 93KB)보다 크다. 첫 화면(목록) 번들은 그대로 두고 `/usage`에 들어갈 때만 받는다 | 한 번들: 모든 화면의 첫 로딩이 약 2.4배가 된다 |
| **조각 받기 실패는 최상위 ErrorBoundary가 받는다** | 배포가 바뀌어 옛 조각 이름이 없어지면 `import()`가 실패한다. 공통 에러 화면이 새로고침을 안내한다. ErrorBoundary가 `BrowserRouter` 바깥이라 머리글까지 사라지는 것을 받아들인다. 드문 경우라 재시도 로직을 따로 두지 않는다 | `lazy` 안에서 재시도: 배포가 정해지지 않았다(8 배포) |
| **고른 달의 근원은 URL이다**. `useUsage`가 `useSearchParams().getAll('month').at(-1)`로 마지막 `month`를 읽고(`get`은 첫 값이다), 이동은 `setSearchParams`(`push`), 틀린 값은 `replace`로 지운다 | 새로고침·뒤로 가기·공유가 따로 코드 없이 지켜진다(SPEC "고른 달"). 상태를 두 곳에 두지 않는다 | `useState`에 두고 URL과 맞추기: 뒤로 가기 때 두 값이 어긋난다 |
| **화면 상태는 순수 reducer**(`lib/usageReducer.ts`)다. 상태는 `loading`(보일 달을 알면 그 달)·`error`·`ready`(응답) 셋이고, 모두 **요청 키**(month 문자열 또는 null + 시도 횟수)를 가진다. hook은 상태의 키가 지금 키와 다르면 렌더 단계에서 `loading`으로 본다(`selectUsageView({ state, key, month })`, `month`는 옛 상태일 때 제목에 쓸 보일 달) | SPEC "화면 상태" 전이를 hook 없이 테스트한다(기존 `workspaceListReducer`와 같은 방식). URL이 바뀐 첫 렌더는 effect가 `started`를 보내기 전이라, 키 비교가 없으면 옛 값이 새 제목 아래 한 번 그려진다 | `useState` 여럿: 이전 값을 지우는 규칙이 흩어진다 |
| **요청은 effect 하나**가 `(검사를 통과한 month 문자열 또는 null, 다시 부르기 횟수)`에 걸려 돈다. cleanup이 `AbortController`로 옛 요청을 취소한다. 틀린 `month`는 null이 되어 첫 effect가 `month` 없이 바로 요청하고, `replace` 뒤에도 키가 같아 다시 돌지 않는다 | 달 연타, 뒤로 가기, 새로 고침, 화면 떠나기가 모두 "effect가 다시 돌거나 사라짐"으로 모인다. `useCurrentUser`와 같은 방식이다 | 동작마다 요청 함수: 취소를 빠뜨리기 쉽다 |
| **"이번 달"은 hook이 `new Date()`로 구해 lib 순수 함수에 넘긴다**(`currentUtcMonth(now)`) | lib은 입력만으로 결과가 정해져야 한다. 테스트는 `vi.setSystemTime`으로 달 경계를 돌린다 | lib에서 `Date.now()`: 스택 규칙 위반 |
| **달은 `{ year, month }` 정수 쌍**(`types/usage.ts`의 `UsageMonth`)으로 다룬다. 문자열은 URL·API 경계에서만 바꾼다 | 이전·다음 달 계산과 비교가 정수로 끝난다. `Date`를 쓰면 시간대와 `0001`년 처리(`Date`의 두 자리 연도 보정)가 끼어든다 | `Date` 객체: 위 문제 |
| **금액은 문자열 그대로 형식만 바꾼다**. 정수 부분을 `BigInt`로 만들어 `Intl.NumberFormat('ko-KR').format`에 넘기고 소수 부분을 붙인다 | `CLAUDE.md` "과금"의 float 금지. `Number(amount)`는 차트 높이에만 쓴다(018 넘김 규칙) | `Number(amount).toLocaleString`: float를 거친다 |
| **응답 검사는 repository가 한다**(SPEC "응답 검사"). 틀리면 응답 전체를 `UNKNOWN_ERROR` | 기존 `workspaceRepository`와 같은 방식이다. 날짜 수 계산은 lib의 `daysInMonth`를 쓴다 | 화면에서 검사: 레이어 규칙 위반 |
| **차트의 형식·툴팁 문구는 lib 함수**(`lib/usageFormat.ts`)를 component가 `tickFormatter`·`Tooltip content`로 쓴다 | 차트는 jsdom에서 크기가 0이라 렌더 테스트가 어렵다. 문구는 lib 테스트로 확인하고, 차트 component 테스트는 "그려진다"까지만 본다 | 차트 렌더 테스트로 툴팁 확인: jsdom 크기 흉내가 필요해 깨지기 쉽다 |
| **초점 옮기기**(다음 달 버튼이 꺼질 때 이전 달 버튼으로)는 표시 component `UsageMonthNav`가 한다 | 버튼 둘의 ref가 그 component 안에 있는 UI 지역 동작이다. "다음 달을 눌렀고 그 결과 꺼짐"을 누를 때 판단해 옮긴다 | page나 hook이 초점을 다룸: ref를 끌어올려야 한다 |
| **머리글 링크는 `NavLink`** | `aria-current="page"`를 붙여 준다. component에서 라우터 링크를 쓰는 것은 흐름 hook 호출이 아니다 | `Link` + 직접 비교: 같은 일을 다시 만든다 |

**번들 측정 방법**(2026-12-22): 빈 폴더에 `recharts@3`·`@visx/{shape,scale,axis,tooltip,responsive}`와 React 19를 설치하고, 막대 차트에 쓰는 import만 담은 파일을 esbuild(`--bundle --minify`, production)로 묶어 gzip 크기를 쟀다. recharts는 135.7KB(React 약 3.4KB 포함), visx는 30.5KB(React 포함)로, React를 빼면 각각 약 132KB, 약 27KB다. 같은 때 콘솔 `npm run build`의 첫 조각은 93.00KB였다.

## 변경 파일

### `src/types/`
| 파일 | 변경 |
|---|---|
| `usage.ts` (새) | `UsageMonth`(`year`, `month` 정수), `UsageAmount`(`usageMs` 정수, `amount` 문자열), `UsageDay`(`date` 문자열 `YYYY-MM-DD` + `UsageAmount`), `UsageWorkspace`(`name`, `firstDate`, `lastDate` + `UsageAmount`), `UsageReport`(`month`, `total`, `days`, `workspaces`) |

### `src/errors/`
- 바꾸지 않는다. 새 `ErrorCode`가 없다(SPEC "에러 케이스").

### `src/data/`
| 파일 | 변경 |
|---|---|
| `usageRepository.ts` (새) | `getUsage({ token, month, signal })`: `GET /usage` 또는 `/usage?month=YYYY-MM`(`month`가 null이면 쿼리 없음). 응답을 SPEC "응답 검사"대로 좁혀 `UsageReport`로. 요청한 `month`와 응답 `month`가 다르면 `UNKNOWN_ERROR` |

### `src/lib/`
| 파일 | 변경 |
|---|---|
| `usageMonth.ts` (새) | `parseMonth(text)`(형식이 틀리면 null. `^[0-9]{4}-[0-9]{2}$`, 연 1~9999, 월 1~12), `formatMonthParam(month)`(`YYYY-MM`), `formatMonthTitle(month)`("2026년 12월 (UTC)"), `daysInMonth(month)`(윤년 규칙), `addMonths(month, delta)`(범위 밖이면 null), `compareMonth(a, b)`, `currentUtcMonth(now)` |
| `usageFormat.ts` (새) | `formatAmount(amount)`("1,234.50원"), `formatDuration(ms)`(분 내림, "1분 미만"), `formatDayLabel(date)`("12월 2일"), `formatPeriod(first, last)`, `formatDayTooltip(day)`("12월 2일 · 1시간 30분 · 150.00원"), `formatDayOfMonth(date)`(가로축 눈금 "2"), `formatAxisAmount(value: number)`(세로축 눈금. recharts가 숫자로 넘기는 표시용 값이라 `Intl.NumberFormat` 최대 소수 둘째 자리, 018 넘김 규칙의 "표시용 숫자"), `hasUsage(report)`(`total.usageMs > 0`) |
| `usageReducer.ts` (새) | 상태 `loading`(`month: UsageMonth \| null`)·`error`(`month`, `error`)·`ready`(`report`), 모두 요청 키를 가진다. 동작 `started`(키, 보일 달), `loaded`, `failed`(키가 다르면 무시). `selectUsageView({ state, key, month })`, `visibleMonthOf(state)`. 달 문자열 도우미 `formatDateInMonth`·`dayInMonth`(repository 검사용)는 `usageMonth.ts`에 둔다. `month`는 다음 달 버튼과 제목에 쓴다 |

### `src/hooks/`
| 파일 | 변경 |
|---|---|
| `useUsage.ts` (새) | URL `month` 읽기 → `parseMonth`. 틀렸거나 이번 달 뒤면 `month`를 지우고 `replace`. 아니면 effect에서 세션을 읽어 `getUsage`, 결과를 reducer로. 401은 `useAuthFailure`. 돌려주는 값: `view`(`selectUsageView`를 거친 상태), `visibleMonth`, `canGoPrev`, `canGoNext`, `goPrev`, `goNext`, `reload`(새로 고침·다시 시도 공용). `month` 없는 요청의 보일 달은 `pendingMonth`(직전 상태가 `month` 없는 요청의 것이면 그 달) |

### `src/components/`
| 파일 | 변경 |
|---|---|
| `AppHeader.tsx`·`.module.css` | 제품 이름 옆에 `NavLink` 두 개("Workspace" `/` `end`, "사용량" `/usage`). 지금 링크는 굵게 + 밑줄. 360px에서 줄바꿈 |
| `UsageMonthNav.tsx`·`.module.css` (새) | 세 상태 모두에 그린다. 달 제목(`<h1 tabIndex=-1>`), 늘 그려 둔 `role="status"` 제목 읽기, 이전·다음 달 버튼, 새로 고침 버튼(늘 켜짐). 초점 옮기기(다음 달이 꺼질 때 이전 달로) |
| `UsageSummary.tsx`·`.module.css` (새) | 월 합계(시간, 금액)와 안내 문구 |
| `UsageDailyChart.tsx`·`.module.css` (새) | recharts 막대 차트. `aria-hidden`, 높이 고정, 폭은 `ResponsiveContainer`. 툴팁은 `formatDayTooltip` |
| `UsageDailyTable.tsx` (새) | `<details>` "날짜별 값 보기" 안의 표(쓴 날만) |
| `UsageWorkspaceTable.tsx` (새) | workspace별 합계 표 |
| `UsageTable.module.css` (새) | 두 표의 공통 스타일(숫자 열 오른쪽 정렬, 360px에서 표만 가로 스크롤 없이 줄바꿈) |

### `src/pages/`
| 파일 | 변경 |
|---|---|
| `UsagePage.tsx`·`.module.css` (새) | `useUsage` 하나를 부르고 상태별로 components를 조립한다. 에러는 `NoticeBar`(`tone="error"`, 늘 그림), "다시 시도" 뒤 초점은 달 제목. 빈 달이면 안내 하나. `default export`도 둔다(`lazy` 용) |

### `src/App.tsx` / `src/main.tsx`
| 파일 | 변경 |
|---|---|
| `App.tsx` | `ConsoleLayoutPage` 아래에 `/usage`(`lazy` + `Suspense`) |

### 테스트 준비
| 파일 | 변경 |
|---|---|
| `src/test/setup.ts` | jsdom에 없는 `ResizeObserver` 최소 대체(`ResponsiveContainer`가 부른다). jsdom이 구현하면 지운다. 폭 0 크기 경고가 테스트 출력에 나오면 `ResponsiveContainer`에 `initialDimension`을 준다(T5에서 확인) |

### 문서
| 파일 | 변경 |
|---|---|
| `console/CLAUDE.md` 고유 모듈 | `usageRepository`, `lib/usageMonth.ts`·`usageFormat.ts`, `useUsage`, 지연 로딩 규칙(무거운 화면은 `lazy`), `AppHeader` 링크 목록 행. `src/test/setup.ts` 행에 `ResizeObserver` 대체를 더한다 |
| `README.md` 화면 표 | `/usage` 행 |
| `docs/design-notes.md` | 차트 라이브러리와 지연 로딩(번들 실측), 금액 문자열 형식 |
| `docs/roadmap.md` | `ui-usage` 체크, 현재 상태 |

## 데이터 변경
- 없음. `localStorage`·정적 데이터 파일을 바꾸지 않는다.

## 외부 의존성
| 대상 | 내용 |
|---|---|
| `GET /api/v1/usage` | 이미 있음(`api-usage`) |
| `recharts` `^3.11` (새 `dependencies`) | peer `react-is`도 함께 설치한다(recharts 3의 peer). React 19를 지원한다(peer 범위 `^19.0.0`). HTML을 직접 넣지 않고 React로 SVG를 그린다(`console/CLAUDE.md` 토큰 보관 규칙에 맞음). 인라인 `style`은 React가 CSSOM으로 넣어 CSP `style-src`의 인라인 속성 제한에 걸리지 않는다. 8 배포에서 CSP를 정할 때 다시 확인한다(SPEC 넘김 규칙) |

## 리스크 / 확인할 것
- **번들 분리 확인**: `npm run build` 출력에서 recharts가 첫 조각이 아니라 사용량 조각에만 있는지 본다. 첫 조각이 지금(약 93KB gzip)보다 크게 늘면 import 경로를 다시 본다.
- **jsdom에서 차트**: `ResponsiveContainer`는 jsdom에서 폭이 0이라 막대를 그리지 않는다. 차트 component 테스트는 깨지지 않고 마운트되는지만 본다. 막대와 툴팁은 브라우저에서 확인한다.
- **recharts 키보드 접근**: 차트를 `aria-hidden`으로 두면 `accessibilityLayer`의 초점이 스크린리더 사용자에게 의미 없는 탭 정지가 된다. 차트 컨테이너에 초점이 들어가지 않게 하고(`tabIndex` 없음, `accessibilityLayer` 끔), 툴팁은 마우스용으로만 둔다. 키보드·스크린리더 사용자는 날짜별 값 표를 쓴다. SPEC "차트"도 이에 맞춰 고쳤다.
- **StrictMode**: effect가 두 번 돌아 첫 요청이 취소되고 다시 간다. 취소 결과를 버리므로 화면은 같다.

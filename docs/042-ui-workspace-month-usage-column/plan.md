# PLAN: ui-workspace-month-usage-column

SPEC: `docs/042-ui-workspace-month-usage-column/spec.md`. API·data 계층은 바뀌지 않는다(`getUsage`를 그대로 쓴다). 레이아웃의 이번 달 사용량 hook이 응답 전체를 Context로 나누고, 목록 표의 크기·사용 칸과 정렬이 그것을 쓴다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/types/` | `workspace.ts` | `WorkspaceSortColumn`의 `price`를 `usage`로. `SizeCellView`(`{ name, level: { filled, total } \| null, spec: string \| null }`), `MonthUsageCellView`(`{ amount: string, detail: string \| null }`). `WorkspaceTableRow`의 `size: string`·`price: PriceCell`을 `size: SizeCellView`·`monthUsage: MonthUsageCellView`로 |
| | `usage.ts` | `MonthlyTotal`은 그대로(상단바). 새 타입 없음(Context 값은 `UsageReport \| null`) |
| `src/lib/` | `usageFormat.ts` | `amountCents(amount): bigint`(형식 `AMOUNT_PATTERN` 재사용, 정렬 비교 전용) |
| | `workspaceTable.ts` | T1: `sizeCellOf({ size, sizes })`(SPEC "크기 칸"), `monthUsageCellOf(selection \| null)`(SPEC "이번 달 사용 칸" 표), `usageSortValue({ ws, usages })`(1개면 `amountCents`, 그 밖 0n). T3: `sortWorkspaces`의 입력 `prices`를 `usages: readonly UsageWorkspace[] \| null`로 바꾸고 bigint 키를 비교한다. `SORT_COLUMNS`·`FIRST_DIRECTION`의 `price` → `usage`(내림). `priceSortValue`는 지운다(쓰는 곳이 없어진다). `priceCellOf`는 상세 화면이 쓰므로 둔다 |
| `src/hooks/` | `useMonthlyTotal.ts` → `useLayoutMonthUsage.ts`(이름 변경) | 응답 전체(`UsageReport \| null`)를 돌려준다. 부르는 때: 처음·`pathname` 변경(지금), 마지막으로 **보낸** 요청에서 5분 뒤(`setTimeout`을 요청마다 다시 건다, 숨은 탭이면 건너뛰고 다음 복귀 때), `visibilitychange`로 보이게 됐고 5분이 지났으면 바로. 요청 트리거는 `(pathname, 차례 번호)` 키의 effect 하나로 모은다(진행 중 취소는 지금과 같다) |
| | `useLayoutMonthUsageContext.ts`(새) | `LayoutMonthUsageContext`(`UsageReport \| null \| undefined`)와 읽기 hook(제공자 밖이면 예외, `useWorkspaceSizesContext`와 같은 방식) |
| | `useConsoleLayout.ts` | `useLayoutMonthUsage`를 부르고 `layoutMonthUsage`를 돌려준다. `monthlyTotal`은 거기서 만든다(`{ month, amount: total.amount }`) |
| | `useWorkspaceTable.ts` | Context에서 사용량을 읽어 행의 `size`(`sizeCellOf`)·`monthUsage`(`selectMonthUsage` → `monthUsageCellOf`)를 만들고, `sortWorkspaces`에 `usages`를 넘긴다. 열 머리 글자 `usageColumnLabel`(응답 `month`, 없으면 `currentUtcMonth(new Date(now))`, `formatMonthUsageLabel`)을 돌려준다 |
| `src/styles/` | `tokens.css` | `--color-level: #3d4f9a` |
| `src/components/` | `WorkspaceTable.tsx`·`.module.css` | 크기 칸(막대 `aria-hidden` + 이름 + 사양), 사용 칸(두 줄), 열 머리(정렬 버튼 + `InfoTip`). `SortHeader`에 정렬 버튼 뒤에 둘 `extra` 슬롯을 더한다. 새 prop `usageColumnLabel`. `PriceText`·`SizeTag`를 표에서 쓰지 않는다 |
| `src/pages/` | `ConsoleLayoutPage.tsx` | `LayoutMonthUsageContext` 제공자를 더한다 |
| | `WorkspaceListPage.tsx` | `usageColumnLabel`을 표에 넘긴다 |
| `e2e/` | 없음 | 표 머리를 이름으로 찾는 곳이 없다(상태 머리만). 마지막에 `npm run e2e`로 확인한다 |

## 결정
- **응답 전체를 Context로**: 상단바(합계)와 목록(항목)이 같은 응답을 쓴다. 목록 화면이 따로 부르면 같은 시각에 요청이 둘이 되고 상단바 합계와 칸의 합이 어긋날 수 있다. Context는 레이아웃이 이미 크기·단가·쿼터를 나누는 방식과 같다.
- **5분은 "보낸 요청" 기준 `setTimeout`**: 고정 주기(`setInterval`)면 경로 이동 직후 또 부를 수 있다. 요청을 보낼 때마다 다시 걸면 규칙이 "마지막 요청에서 5분" 하나가 된다. 숨은 탭에서 만료되면 부르지 않고 표시만 해 두고, 보이게 될 때 부른다.
- **행 값은 글자로 만든다**: `sizeCellOf`·`monthUsageCellOf`가 보일 글자까지 만들어 컴포넌트는 그리기만 한다(041의 `createdAt`과 같은 방식). 막대는 `{ filled, total }` 숫자만 넘긴다.
- **정렬 키 bigint**: 금액을 float로 바꾸지 않는다(018). `sortKeyOf`가 `string | number | bigint`를 돌려주고 비교 함수가 종류별로 비교한다.
- **hook 이름 변경**: 합계만 돌려주던 `useMonthlyTotal`이 응답 전체를 돌려주므로 이름을 바꾼다. 상세 화면의 `useCurrentMonthUsage`와 헷갈리지 않게 "레이아웃"을 이름에 넣는다. 상세 화면은 이 Context를 쓰지 않는다(SPEC 범위 제외. 상세는 불러오는 중·실패·다시 시도를 보여야 하는데 레이아웃 요청은 실패를 알리지 않는다). 테스트 파일도 함께 옮긴다.
- **타이머 자리**: `setTimeout`은 요청 effect 안에서 요청과 함께 걸고, 그 effect의 cleanup에서 abort와 함께 `clearTimeout`한다. 콜백은 탭이 보일 때만 차례 번호를 올리고(숨었으면 아무것도 하지 않는다), `visibilitychange`가 보낸 시각(ref, effect·이벤트 안에서만 읽고 쓴다)과 5분을 비교해 올린다. state는 타이머·이벤트 콜백에서만 바꾸므로 `set-state-in-effect`에 걸리지 않는다. 테스트는 `Object.defineProperty(document, 'visibilityState', { configurable: true, … })`와 가짜 타이머(`act` 안 `advanceTimersByTimeAsync`)로 본다.
- **정렬 비교 하나로**: `sortKeyOf`가 `string | number | bigint`를 돌려주고 비교는 `a < b ? -1 : a > b ? 1 : 0` 하나로 한다(세 종류 모두 맞다).

## 데이터 변경
- URL `sort`의 값 `price`·`-price`가 `usage`·`-usage`로 바뀐다. 옛 값은 040의 "모르는 값은 지운다"로 기본 정렬이 된다(저장 데이터 없음).

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- `useMonthlyTotal` 테스트는 경로 변경만 본다. 5분 타이머·탭 숨김을 가짜 타이머(`setTimeout`)와 `document.visibilityState` 흉내로 더한다.
- 목록 화면 테스트·레이아웃 테스트에 새 Context 제공자가 필요하다(없으면 예외).
- 040 정렬 테스트(`price`)와 `useWorkspaceFilter` 테스트의 `sort=-price`를 `usage`로 바꾸고, `price`가 지워지는 경우를 더한다.

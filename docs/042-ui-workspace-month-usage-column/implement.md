# IMPLEMENT: ui-workspace-month-usage-column

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `SizeCellView`·`MonthUsageCellView` 타입, `amountCents`, `sizeCellOf`·`monthUsageCellOf`·`usageSortValue`. lib 테스트(막대 단계·목록 모름·없는 크기, 칸 네 경우, 정렬 값 1개·모름·0개·지운 같은 이름·2개 이상, 형식 아닌 금액 예외). `selectMonthUsage`는 `lib/monthUsageSelection.ts`로 옮겼다(아래). lint·format·typecheck·`npm test`(1465)·build 통과 |
| T2 레이아웃 사용량 hook | 완료 | `useMonthlyTotal` → `useLayoutMonthUsage`(응답 전체, 보낸 요청에서 5분 뒤 다시, 숨은 탭은 건너뛰고 보이면 5분 지났을 때 바로, 언마운트 때 요청·타이머 정리). `LayoutMonthUsageContext`를 레이아웃이 제공하고 상단바 합계는 `useConsoleLayout`이 응답에서 만든다. hook 테스트(가짜 `setTimeout`·Date, `visibilityState` 흉내) 5개를 더했고, 타이머 콜백의 보임 검사·복귀 때 5분 비교를 빼면 각각 실패함을 확인. 레이아웃 테스트: 본문이 Context로 같은 응답을 받고 요청은 하나. `npm test`(1470)·build 통과 |
| T3 정렬과 목록 행 | 완료 | 정렬 열 `price` → `usage`(처음 내림), `sortWorkspaces`는 `usages`를 받고 비교를 `<`·`>` 하나로(string·number·bigint), `priceSortValue` 제거. 행의 `size`(`sizeCellOf`)·`monthUsage`(`selectMonthUsage` → `monthUsageCellOf`), 열 머리 글자 `usageColumnLabel`(응답 달, 없으면 `useMinuteClock`의 UTC 달). 표는 두 칸을 글자로만 그린다(막대·두 줄 모양·ⓘ는 T4). 테스트: lib 정렬(문자열 비교면 틀리는 "100.00"·"9.00", 사용량 모름이면 최신순), 옛 `sort=price`·`-price`는 지움, `useWorkspaceFilter`, 표 행 픽스처·머리 글자, 목록 화면(Context 제공자, 0개 "0.00원 0분", 모름 "—"와 UTC 달 머리, 크기 목록 모름, 금액 정렬과 URL `-usage`). `npm test`(1474)·build 통과 |

## spec과 달라진 점
- `selectMonthUsage`를 `lib/workspaceDetail.ts`에서 새 파일 `lib/monthUsageSelection.ts`로 옮겼다(테스트도). `workspaceDetail`이 이미 `workspaceTable`을 import해서, `workspaceTable`의 `usageSortValue`가 그것을 쓰면 순환 import가 된다. 동작은 같다. `console/CLAUDE.md` 표의 경로는 T5에서 고친다.

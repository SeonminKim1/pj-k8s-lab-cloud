# IMPLEMENT: ui-workspace-month-usage-column

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `SizeCellView`·`MonthUsageCellView` 타입, `amountCents`, `sizeCellOf`·`monthUsageCellOf`·`usageSortValue`. lib 테스트(막대 단계·목록 모름·없는 크기, 칸 네 경우, 정렬 값 1개·모름·0개·지운 같은 이름·2개 이상, 형식 아닌 금액 예외). `selectMonthUsage`는 `lib/monthUsageSelection.ts`로 옮겼다(아래). lint·format·typecheck·`npm test`(1465)·build 통과 |

## spec과 달라진 점
- `selectMonthUsage`를 `lib/workspaceDetail.ts`에서 새 파일 `lib/monthUsageSelection.ts`로 옮겼다(테스트도). `workspaceDetail`이 이미 `workspaceTable`을 import해서, `workspaceTable`의 `usageSortValue`가 그것을 쓰면 순환 import가 된다. 동작은 같다. `console/CLAUDE.md` 표의 경로는 T5에서 고친다.

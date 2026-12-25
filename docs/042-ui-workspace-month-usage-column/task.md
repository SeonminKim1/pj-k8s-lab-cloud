# TASK: ui-workspace-month-usage-column

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4
5. (순차) T5

## 작업
- [x] T1 [ui-workspace-month-usage-column] types·lib 새 순수 함수: `SizeCellView`·`MonthUsageCellView` 타입, `amountCents`, `sizeCellOf`, `monthUsageCellOf`, `usageSortValue` + lib 테스트. 정렬 열·`sortWorkspaces`·행 타입은 쓰는 곳과 함께 T3에서 바꾼다(커밋마다 typecheck 통과) — 선행: 없음
- [x] T2 [ui-workspace-month-usage-column] 레이아웃 사용량 hook: `useMonthlyTotal` → `useLayoutMonthUsage`(응답 전체, 보낸 요청에서 5분 뒤 다시, 숨은 탭 건너뛰기, 보이면 5분 지났을 때 바로, 정리), `LayoutMonthUsageContext`, `useConsoleLayout`·`ConsoleLayoutPage` 연결(상단바 합계는 그대로) + hook·레이아웃 테스트 — 선행: 없음
- [x] T3 [ui-workspace-month-usage-column] 정렬과 목록 행: 정렬 열 `price` → `usage`(`SORT_COLUMNS`·`FIRST_DIRECTION`), `sortWorkspaces`의 `usages` 입력과 비교 하나로, `priceSortValue` 제거, `WorkspaceTableRow`의 `size`·`monthUsage`, `useWorkspaceTable`(Context 읽기, 행 만들기, 열 머리 글자), 표는 새 행 값의 글자만 우선 그림 + 테스트(lib 정렬 `price` → `usage`와 모르는 `sort=price` 지우기, `useWorkspaceFilter`의 `sort=-price`, `WorkspaceTable.test.tsx` 행 픽스처와 `price` 머리, 목록 화면 테스트의 Context 제공자) — 선행: T1, T2
- [x] T4 [ui-workspace-month-usage-column] 표 그리기: `--color-level`, 크기 칸(막대·이름·사양), 사용 칸 두 줄, 열 머리 "{M}월 사용" + ⓘ(`SortHeader` 슬롯) + 컴포넌트 테스트(열 머리 이름 고정, 막대 숨김, 0개·2개 이상·모름) — 선행: T3
- [x] T5 [ui-workspace-month-usage-column] 브라우저 확인(360px·1280px, 로컬 k3d에서 사용량이 있는 workspace로 사용량 화면과 같은 값인지), `npm run e2e`, 문서 갱신(024·025·026·040 SPEC, `docs/ui-design.md`, `console/CLAUDE.md`의 `useMonthlyTotal` 행, `docs/design-notes.md`·로드맵), `implement.md` — 선행: T4

# PLAN: ui-console-density-list

## 변경 파일
경로는 `console/` 기준이다.

- `src/types/`
  - `workspace.ts`: 목록 행(`WorkspaceTableRow`)에서 `monthUsage`를 빼고, 크기 칸을 유형 태그 값 + `cpu`·`memory` 글자로 바꾼다. `createdAt`은 정확한 시각과 `dateTime`만 남긴다. 정렬 열에서 `usage`를 뺀다. `MonthUsageCellView`는 목록만 쓰므로 지운다.
- `src/lib/`
  - `workspaceTable.ts`: `monthUsageCellOf`·`usageSortValue`와 정렬의 `usage` 갈래를 지운다(`SORT_COLUMNS`, `FIRST_DIRECTION`, `sortKeyOf`). `sizeCellOf`는 CPU·메모리 글자를 따로 돌려준다. 목록에 없는 유형이면 "—".
  - `dateFormat.ts`: 목록이 쓰던 `formatRelativeTime`·`createdAtViewOf`를 정확한 시각 묶음(`formatKoreaDateTime` + ISO)으로 바꾼다. 상대 시각 함수는 목록만 쓰므로 지운다.
- `src/hooks/`
  - `useWorkspaceTable.ts`: 레이아웃 이번 달 사용량 읽기와 `useMinuteClock`을 뺀다.
  - `useMinuteClock.ts`(+ 테스트): 쓰는 곳이 없어지므로 지운다.
  - `useLayoutMonthUsageContext.ts`(context와 읽는 hook): 목록만 읽었으므로 지운다. `pages/ConsoleLayoutPage.tsx`의 provider도 지운다. 상단바는 레이아웃이 `useLayoutMonthUsage`로 받은 값을 그대로 쓴다(5분마다 다시 부르기도 그대로).
  - `useWorkspaceDetail.ts`: 개요 view에 유형 단계(`sizeLevel`)를 더한다.
- `src/components/`
  - 공통 크기: `Button`·`TextField`·`Table`·`PageHeader`·`AppTopBar`·`AppSidebar`·`WorkspaceFilterBar`·`WorkspaceListNotice`의 `.module.css`, `pages/ConsoleLayoutPage.module.css`.
  - 유형 태그: `SizeTag`(`level` prop을 받아 막대 + 이름, `SizeLevel`을 안에 쓴다)·`SizeLevel`(색을 `--color-text`·`--color-text-disabled`로). `WorkspaceOverview`는 단계를 넘기고, `PricingTable` 첫 열은 `SizeLevel` + 이름 대신 `SizeTag`를 쓴다.
  - 목록 표: `WorkspaceTable.tsx`·`.module.css`(열·폭·맞춤, `MonthUsageCell`과 머리 ⓘ 삭제, 상태 ⓘ, 만든 시각, 이름 색). `WorkspaceActions`(꺼진 "열기"를 글자만).
  - 설명 풍선: `InfoTip.tsx`(마우스 올림 = 잠깐 열림, 누름 = 고정 열림, `pointerType` 구분, 글자 버튼 `textTrigger` 삭제)·`.module.css`(`.textButton` 삭제).
  - 문구: `WorkspaceFilterBar`, `WorkspaceCreateDialog`, `WorkspaceOverview`, `WorkspaceDeleteDialog`, `PricingTable`(머리, 표 이름, "지금 더 실행" 풍선 `MORE_TIP_TEXT`).
- `src/pages/`
  - `PricingPage.tsx`: 제목·다시 시도 이름.
- `src/styles/`
  - `tokens.css`: `--color-level` 삭제.
- `e2e/`
  - `layout.spec.ts`: 요금 표 영역 이름(`인스턴스 유형별 요금 표`, T2). 실패 행의 짧은 사유 글자(`FAILURE_SHORT`)가 보이는지 보던 검사를 ⓘ 버튼 이름 확인으로(T5).
- 테스트: 위 파일 옆 `*.test.ts(x)`(바뀐 문구·열·정렬·풍선 동작).

## 데이터 변경
- 저장소 형식: 없음. 정렬은 URL에만 있고(`localStorage` 없음), 옛 `?sort=usage`는 지금 `parseSortParam`이 기본 정렬로 보고 지운다.
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. API·OpenAPI 스냅샷도 그대로다.

## 결정
| 문제 | 결정 | 버린 안 |
|---|---|---|
| 표 크기를 어디서 바꾸나 | 공통 `Table.module.css`. 요금·사용량 표도 행 44px이 된다 | 목록 표만 바꾸기: 같은 콘솔의 표 밀도가 갈린다 |
| 입력칸 32px과 iOS 확대 | 768px 이상에서만 32px·14px, 미만은 40px·16px | 모든 폭 32px: iOS가 16px 미만 입력칸에 초점이 가면 확대한다 |
| ⓘ 잠깐 열림과 터치 | `pointerenter`/`pointerleave`에서 `pointerType === 'mouse'`일 때만 연다 | `mouseenter`: 터치 뒤 따라오는 가짜 마우스 이벤트로 열렸다 닫힌다 |
| 잠깐 열림의 읽어 주기 | 풍선을 `role="status"` 밖에 `aria-hidden`으로 그리고 `aria-expanded`는 `false`로 둔다. 지금은 풍선이 `role="status"` 안에서 채워질 때만 그려지므로 그리는 자리를 나누는 구조 변경이다 | 채우기: 마우스가 지나갈 때마다 화면 읽기가 문장을 읽는다 |
| 잠깐 열림을 닫는 때 | 기존 `Tooltip`과 같다: 나가고 100ms 안에 돌아오지 않으면 닫고, 풍선 위로 옮기면 남는다(WCAG 1.4.13) | 버튼을 떠나면 바로 닫기: 풍선 위로 옮길 수 없다 |
| 레이아웃의 이번 달 사용량 context | 지운다 | 남겨 두기: 읽는 곳이 없는 코드다 |
| 동작 열 폭 | 남는 폭을 모두 갖는다(`<col>` 폭 없음), 최소 140px은 표 최소 폭으로 지킨다 | 열마다 비율 분배(050): 이름을 넓게 두지 않으면서 데이터 열을 모으려면 남는 폭을 한 곳에 몰아야 한다 |

## 리스크 / 확인할 것
- 공통 크기가 로그인·가입·만들기 대화상자·요금·사용량 화면에도 닿는다. 360px·1280px에서 모든 화면을 찍어 겹침을 본다(`npm run e2e`의 겹침 검사 + 스크린샷).
- 상태 칸이 140px로 좁아진다. 가장 넓은 배지("알 수 없음") + ⓘ가 한 줄에 들어가는지 실측한다.
- `InfoTip`의 열림이 두 갈래가 되므로, 038의 초점·Esc·폴링 사라짐 규칙 테스트가 그대로 통과해야 한다.

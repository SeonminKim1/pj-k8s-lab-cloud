# PLAN: ui-workspace-list-tools

SPEC: `docs/040-ui-workspace-list-tools/spec.md`. 목록 화면의 조건(URL)·행 순서·표 머리와 `ActionMenu` 닫힘만 바뀐다. data·errors·API와 상세 화면은 바뀌지 않는다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/types/` | `workspace.ts` | `WorkspaceSortColumn`(`name`·`status`·`price`·`created`), `WorkspaceSort`(`{ column, direction: 'asc' \| 'desc' }`). `WorkspaceTableRow`는 그대로(정렬은 행을 만들기 전 항목에 한다) |
| `src/lib/` | `workspaceTable.ts` | `WorkspaceFilter`에 `size: string \| null`(null = 모든 크기). `matchesFilter`·`isDefaultFilter`가 크기를 본다. 새 함수: `parseSortParam`(8개 값 → `WorkspaceSort`, 기본값 `-created`와 틀린 값 → 지울 표시), `sortParamOf`(기본이면 null), `nextSort(current, column)`(SPEC "누르기"), `sortWorkspaces({ items, sort, prices })`(같은 값은 만든 시각 최신 → 이름 오름), `STATUS_SORT_RANK`, `priceSortValue`(`priceCellOf`가 `perHour`면 단가, 아니면 0), `parseSizeParam`(빈 값·64자 이상 → 지울 표시), `sizeFilterOptions({ apiSizes, itemSizes, selected })`(SPEC "선택지 순서") |
| `src/hooks/` | `useWorkspaceFilter.ts` | 화면 값(draft)에 `size`·`sort`를 더한다. 입력 `{ validSizes: ReadonlySet<string> \| null }`(크기 목록과 목록 항목을 모두 받았을 때만 값). URL에서 들어온 `size`를 값마다 한 번만 판정하고(판정한 값을 ref에 기록. 이 hook이 쓴 값은 쓸 때 ref에 넣어 판정하지 않는다), 틀리면 URL `size`를 지우고 draft의 크기도 null로. 빈 값·64자 이상·틀린 `sort`는 바로 지운다(지금 `status` 지우기와 같은 effect). `setSize`·`setSort`(=`toggleSort(column)`)를 더하고, `clear`는 검색·상태·크기만 |
| | `useWorkspaceTable.ts` | `validSizes`(크기 목록 API 이름 ∪ 목록 항목 `size`)를 만들어 넘기고(크기 목록이 null이거나 `list.state.load !== 'ready'`면 null), 거른 항목을 `sortWorkspaces`로 정렬한 뒤 행을 만든다. 크기 선택지(`sizeOptions`)를 돌려준다. **초점 지키기**: 표 안 초점 요소를 ref에 두고(지금 `onTableFocus`가 행 이름을 두는 곳에 요소도), 행 순서(이름 목록)가 바뀐 렌더의 layout effect에서 `document.activeElement`가 본문이고 그 요소가 문서에 있으면 `focus({ preventScroll: true })`. 기록된 요소가 `[role="menu"]` 안이면 되돌리지 않는다(`ActionMenu`가 닫으며 버튼으로 옮긴다. 두 번 옮기지 않게). 행이 사라진 경우는 지금 effect(목록 제목) 그대로 |
| `src/components/` | `WorkspaceTable.tsx`·`.module.css` | props `sort`·`onSortChange(column)`. 정렬 가능한 네 머리에 `SortHeaderButton`(파일 안 작은 컴포넌트: 글자 + 화살표 SVG), 정렬된 `th`에만 `aria-sort` |
| | `WorkspaceFilterBar.tsx`·`.module.css` | 크기 select(상태 select와 같은 모양, 숨긴 라벨 "크기", 첫 선택지 "모든 크기"), 조건이 걸리면 "N개 중 M개" 옆에 "조건 지우기"(`Button` `ghost` `sm`). props `size`·`sizeOptions`·`onSizeChange`·`onClear` |
| | `ActionMenu.tsx` | 열린 동안 rAF로 버튼의 `top`·`left`를 열 때 값(위치를 정한 layout effect에서 잼)과 비교해 1px 이상 다르면 닫는다. 초점이 메뉴 안이었으면 버튼으로(지금 `close(focusLost)` 판정 그대로). 기준은 ref에 두고, 루프는 `[open]`에만 의존하는 별도 effect다(`setPosition`으로 다시 그려도 기준을 다시 재거나 루프를 다시 시작하지 않는다). 머리 주석도 고친다 |
| `src/pages/` | `WorkspaceListPage.tsx` | 결과 0개 안내에서 "조건 지우기" 버튼을 뺀다. 표·조건 줄에 새 props |
| 테스트 | `workspaceTable.test.ts`, `useWorkspaceFilter.test.ts`, `ActionMenu.test.tsx`, `WorkspaceFilterBar.test.tsx`, `WorkspaceTable.test.tsx`, `WorkspaceListPage.test.tsx` | 아래 "테스트" |
| `e2e/` | `layout.spec.ts` | 가짜 목록을 서버 순서에서 실패 행이 뒤에 오고 만든 시각이 다르게 바꾼다. 360px·1280px 목록 단계에서 상태 머리를 눌러 실패 행이 2번째 → 1번째가 되고 `aria-sort`가 붙는지, 넘침 검사(기존)가 새 조건 줄·머리 버튼까지 재는지 |

### 테스트
- **lib**: 각 열 오름·내림, 같은 값 잇기(최신 → 이름), 상태 순위 표 전체, 요금 값(과금 중만 단가, 단가 모름 → 0), `nextSort` 전이(다른 열 → 처음 방향, 같은 열 → 뒤집기, 만든 시각 오름 → 기본), URL 값 8개 왕복, 틀린·빈·`-created` 값, 크기 선택지 순서(API 순서 → 옛 크기 이름순 → 고른 값), 크기 거르기.
- **hook**: URL ↔ draft(정렬·크기 쓰기는 `replace`, 기본값은 쿼리에서 뺌), 빈 `sort=`·`size=` 즉시 지움, `size` 판정이 `validSizes`가 생긴 뒤 한 번만이고 지우면 draft도 null, 필터에서 고른 값은 판정하지 않음, 판정 뒤 행이 사라져도 지우지 않음, 크기 목록 실패(`validSizes` null)면 그대로, `clear`가 정렬을 남김.
- **ActionMenu**: `getBoundingClientRect`를 흉내 내고 실제 rAF를 기다려(`InfoTip.test.tsx`처럼) 버튼 위치가 바뀌면 닫힘(메뉴 안 초점 → 버튼), 그대로면 열림 유지, 닫힌 동안 rAF 없음.
- **화면**: 머리 버튼 누르기 → 행 순서·`aria-sort`·URL, 크기 필터, 조건 지우기(정렬 유지, 검색칸 초점), 결과 0개 안내에 버튼 없음, 행 순서가 바뀌어 초점이 본문으로 빠지면 되돌림(`useWorkspaceTable` 테스트 파일은 없어 `WorkspaceListPage.test.tsx`에서 본다).

## 결정
| 결정 | 이유 | 버린 대안 |
|---|---|---|
| 정렬도 `useWorkspaceFilter`의 draft·URL 흐름에 넣는다 | BrowserRouter가 위치 변경을 늦게 반영하는 문제(026)를 이미 푸는 곳이다. 정렬만 URL 값으로 그리면 누른 직후 머리 화살표가 한 번 옛 값으로 그려진다 | 정렬용 hook을 따로(같은 draft 코드가 두 벌) |
| 크기 판정은 hook이 받은 `validSizes`로, 값마다 한 번 | 크기 목록·목록 도착 시점이 다르다. 한 번만 보면 폴링으로 행이 사라져도 조건이 말없이 풀리지 않는다(SPEC 리뷰) | 렌더마다 판정(마지막 옛 크기 행이 지워지면 조건이 사라짐) |
| 정렬은 거른 항목(`Workspace`)에 하고 행은 그 뒤에 만든다 | 정렬 키(만든 시각 `Date`, 서버 `status`)가 행(`createdAtText`, 표시 상태)보다 원본에 있다 | 행에 정렬 키를 더하기(행 타입이 커지고 표가 쓰지 않는 값이 생긴다) |
| `ActionMenu`는 따라가지 않고 닫는다 | 유저 결정. 위치 계산(위로·아래로)을 매 프레임 다시 하지 않아도 된다 | `InfoTip`처럼 따라가기 |
| 초점 되돌리기는 화면 hook에서 | 표 안 초점 추적(`onTableFocus`)이 이미 여기 있다 | 행 컴포넌트마다(행이 옮겨졌는지 행은 모른다. `memo`라 다시 그려지지도 않는다) |

## 데이터 변경
- `localStorage` 형식은 그대로다. URL 쿼리에 `sort`·`size`가 생긴다(북마크 형식. 기본값은 빼므로 기존 링크는 그대로 열린다).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. 화살표는 SVG를 직접 둔다.

## 리스크 / 확인할 것
- **초점 잃기 재현**: 초점을 가진 노드가 옮겨질 때 Chromium·WebKit·Firefox가 초점을 잃는지, blur가 일어나는지가 엔진마다 다를 수 있다. jsdom은 노드를 옮겨도 초점을 잃지 않을 수 있어 화면 테스트는 `activeElement`를 본문으로 만든 상태를 흉내 낸다. 실제 세 브라우저에서 폴링으로 순서가 바뀔 때 행 이름 링크에 둔 초점이 남는지 본다.
- **빈 곳을 누른 유저의 초점**: 표 안 요소에서 빈 곳을 눌러 초점이 본문으로 간 직후 순서가 바뀌면 그 요소로 초점을 되돌릴 수 있다. 지금 `onTableBlur`가 "행이 아직 문서에 있으면 유저가 떠난 것"으로 기록을 지우므로 같은 판정을 요소 기록에도 쓴다. 엔진마다 blur 시점의 `isConnected`가 다른지 위 확인에서 함께 본다. 옮기는 도중이 아니라 다시 넣은 뒤에 blur가 나서 기록이 지워지면, blur 때 바로 지우지 않고 다음 프레임에 "초점이 본문이고 순서가 그대로"일 때 지우는 방식으로 바꾼다.
- **열 폭 흔들림**: 머리에 화살표가 생겨 열 폭이 넓어진다. 1280px·360px에서 표가 늘어나는 폭을 스크린샷으로 본다.
- **`ActionMenu` 닫힘의 거짓 양성**: 열린 직후 글꼴 적용·`NoticeBar` 등장으로 닫힐 수 있다(SPEC "의도"). 실제 화면에서 메뉴를 열었을 때 이유 없이 닫히지 않는지 본다.

## 변경: 2026-12-25 초점 되돌리기 코드를 두지 않는다 (T4)
- `useWorkspaceTable`의 "초점 지키기" layout effect를 짰지만, 빼도 테스트가 그대로 통과했다. React 19의 커밋이 그 전에 초점을 가졌던 요소가 문서에 남아 있으면 `focus()`로 되돌린다(`react-dom-client`의 `priorFocusedElem`). 그래서 코드를 지우고 "행이 옮겨져도 초점이 남는다"는 회귀 테스트만 둔다(jsdom은 노드를 옮겨도 초점을 잃지 않아 테스트에서 잃게 흉내 낸다).
- 버린 대안: 화면 hook의 layout effect로 되돌리기(처음 계획). 메뉴 안 초점 건너뛰기, blur 시점 `isConnected` 리스크도 함께 없어진다.
- 남는 리스크: React 내부 동작에 기댄다(공개 문서의 보장이 아니다). 회귀 테스트와 세 브라우저 확인(T5)으로 묶는다.

## 변경: 2026-12-25 코드 리뷰 반영
- 크기 판정: "값마다 한 번"을 "맞다고 판정한 값과 고른 값만 다시 보지 않는다"로 바꿨다. 틀려서 지운 값이 같은 화면에서 링크로 다시 들어오면 판정 기록 때문에 남던 문제다. 지우는 중인 값(`invalidSize`)은 URL에서 빠지면 비운다.
- 정렬 머리는 공통 `Button`이 아니라 `<button>`을 직접 그린다. 머리 글자 모양 그대로(여백·높이·hover 배경 없음)여야 해 `Button`의 어느 종류와도 맞지 않는다. 메뉴 항목(`menuitem`)과 같은 예외로 `console/CLAUDE.md`에 적었다. 버린 대안: `Button`에 글자 모양 종류 더하기(한 곳만 쓰는 종류가 024 표에 생긴다).
- 고치지 않음: 단가를 받기 전 요금 정렬은 모든 행이 0이라 단가가 오면 한 번 다시 정렬된다(SPEC "요금 값"에서 받아들임).

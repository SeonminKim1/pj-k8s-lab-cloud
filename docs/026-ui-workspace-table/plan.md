# PLAN: ui-workspace-table

SPEC: `docs/026-ui-workspace-table/spec.md`. 레이어 순서(Page → Hook → Lib / Data)대로 적는다. 경로는 `console/` 기준이다.

## 설계 결정
| 결정 | 내용 | 버린 대안 |
|---|---|---|
| 토스트 상태는 레이아웃이 가진다 | `useToasts`(레이아웃)가 목록·타이머를 갖고 Context로 나눈다. 목록 폴링 Context(025)와 같은 방식이다. 상세 화면도 같은 영역을 쓴다 | 목록 화면 안에 두기: 상세 화면에서 다시 만들어야 한다 |
| 토스트의 다음 동작은 함수로 담는다 | 토스트 항목이 `{ label, ariaLabel, run }`을 가진다. 다시 시도의 `run`은 `useWorkspaceList`의 안정된 콜백이다. 경로가 바뀌면 토스트를 모두 지우므로(SPEC) 화면을 떠난 뒤 실행되지 않는다. 그래도 `mountedRef`가 막는다 | 동작 종류만 담고 화면이 해석: 토스트 영역(레이아웃)이 목록 화면의 함수를 찾을 길이 없다 |
| 동작 결과는 hook이 토스트로 보낸다 | `useWorkspaceList`가 `notify` 대신 토스트 Context의 `show`를 부른다. 문구는 순수 함수(`lib/workspaceToast.ts`)가 만든다 | reducer의 `notice`를 page가 토스트로 옮기기: 같은 일을 두 번 한다 |
| 삭제 확인은 page, 요청은 hook | 모달을 열 이름(UI 지역 상태)은 page가 가진다. hook의 `remove`는 확인 창 없이 바로 요청한다(모달과 다시 시도가 함께 쓴다) | hook이 모달 상태까지: 표시 상태가 hook에 섞인다 |
| 단가는 Context로 넘긴다 | 레이아웃이 이미 받은 크기별 단가(`useWorkspaceSizes`)를 `WorkspacePricesContext`로 화면에 준다. 사이드바와 같은 값이라 합이 맞는다 | 목록 화면이 따로 부르기: 요청이 늘고 사이드바와 값이 어긋날 수 있다 |
| 조건은 URL에 두고 화면은 지역 값으로 그린다 | `useWorkspaceFilter`가 `useSearchParams`에서 읽고 `replace`로 쓴다. 검색칸·필터는 지역 값으로 바로 그리고, 이 hook이 쓴 URL 변경은 `location.state`로 표시해 표시 없는 변경(처음 진입, 링크)만 지역 값에 옮긴다(코드 리뷰에서 바꿈) | URL 값을 그대로 그리기: BrowserRouter가 위치 변경을 transition으로 늦게 반영해 입력이 되돌아가거나 한글 조합이 깨진다. `useTransitions={false}`: 지연 로딩 화면으로 옮길 때의 동작까지 앱 전체가 바뀐다 |
| `⋯` 메뉴는 화면 기준 위치(`position: fixed`)에 띄운다 | 열 때 버튼의 `getBoundingClientRect`로 위치를 정한다. 스크롤(capture)·창 크기 변경에 닫는다. 표의 가로 스크롤 영역에 잘리지 않는다 | 포털: 초점 순서가 버튼과 떨어진다. CSS anchor positioning: 지원 브라우저가 고르지 않다 |
| 표는 공통 CSS + 화면별 컴포넌트 | `components/Table.module.css`(스크롤 영역, 고정 첫 열, 행 모양)를 두고 `WorkspaceTable`이 쓴다. 상세 화면의 표도 이 CSS를 쓴다 | 범용 `<DataTable columns=…>`: 표가 하나뿐이라 이르다 |
| 토스트 Context에는 안정된 함수만 | Context 값은 `show`·`dismiss`뿐이다. 토스트 목록은 레이아웃이 `ToastRegion`에 props로 넘긴다. `show`가 바뀌면 `useWorkspaceList`의 동작 콜백 의존성이 흔들리기 때문이다 | 목록까지 Context에: 토스트마다 목록 화면이 다시 그려진다 |
| 타이머는 토스트 목록을 키로 한 effect에서 | 성공 토스트마다 남은 시간을 두고, 멈추지 않은 것만 effect에서 `setTimeout`을 걸고 cleanup에서 지운다. 멈춤은 토스트마다 마우스·초점 두 원인을 따로 센다(둘 다 풀려야 다시 센다). 같은 `key`로 바뀌면 맨 위로 올리고 5초를 다시 센다 | `show` 안에서 타이머: StrictMode 두 번 실행·언마운트에 타이머가 남는다 |
| 초점은 화면 hook이 행 요소를 이름으로 찾는다 | `useWorkspaceTable`(목록·조건·단가를 묶는 화면 hook)이 이름별 이름 칸·`⋯` 버튼 요소 맵(ref)을 갖고, `WorkspaceTable`은 콜백 ref로 등록만 한다. 초점이 든 행은 `tr`의 `data-row-name`으로 안다. 동작 시작(행 버튼·다시 시도 모두)은 `useWorkspaceList({ onActionStarted })` 콜백으로 알린다(ref로 최신 값). 그 행이 표에 있으면 이름 칸으로, 없으면 둔다 | 반환값 boolean만: 다시 시도는 레이아웃의 토스트에서 불려 결과를 받지 못한다. page가 직접 맵을 갖기: page가 hook을 셋(목록·조건·단가) 부르게 되어 "page는 hook 하나" 규칙에 어긋난다 |
| 토스트 버튼 뒤 초점 | 레이아웃이 닫기·다시 시도를 누르면 먼저 `mainRef.current.querySelector('h1')`(화면 제목)에 초점을 주고 `run`을 부른다. 다시 시도로 동작이 시작되면 위의 `onActionStarted`가 행으로 다시 옮긴다. "사용량 보기"는 이동한 화면을 따르므로 제목에 초점을 주지 않는다 | 화면이 제목 ref를 레이아웃에 넘기기: Context가 하나 더 는다 |
| 만들기 대화상자는 그대로 | `onCreated(name)`로 이름만 넘기게 고친다. Modal로 옮기지 않는다(PRD 범위 제외) | |

## 변경 파일

### `src/types/`
- `workspace.ts`: `WorkspaceStatusFilter`(`'all'`·`'running'`·`'pending'`·`'stopped'`·`'failed'`·`'deleting'`), `PriceCell`(`none`·`free`·`freeKeepFiles`·`perHour`·`perHourPending`, 단가 포함) 타입 추가
- `toast.ts`(새): `Toast`(`id`, `key`, `tone` `info`·`error`, `message`, `action`), `ToastAction`(`label`, `ariaLabel`, `run`)

### `src/errors/`
- 바꾸지 않는다(새 `ErrorCode` 없음)

### `src/lib/`
- `workspaceTable.ts`(새): 순수 함수와 테스트
  - `priceCellOf({ ws, prices })`: SPEC "요금 칸" 1~7행
  - `parseStatusFilter(value)`, `matchesFilter({ ws, query, status })`, `filterWorkspaces(...)`: SPEC "검색·필터"(앞뒤 공백, 대소문자, 200자)
  - `rowActions(ws, busy)`: `availableActions`(020) 결과를 주 버튼과 메뉴 항목으로 나눈다(SPEC "동작 배치"). 삭제 모달의 삭제 켜짐과 다시 시도의 켜짐 판정도 이것을 쓴다
- `toastQueue.ts`(새): 토스트 목록 전이(추가, 같은 `key` 바꾸기, 3개 넘으면 오래된 성공부터 빼기, 지우기, 모두 지우기)와 테스트
- `workspaceToast.ts`(새): 동작별 성공·실패 문구와 다음 동작 종류(SPEC "토스트" 두 표)
- `workspaceListReducer.ts`: `notice`·`notify`·`dismissNotice` 제거(처리 중 `busy`만 남는다). 테스트 고침
- `workspaceStatus.ts`: 바꾸지 않는다

### `src/hooks/`
- `useToasts.ts`(새): 레이아웃용. `toastQueue` reducer, 성공 토스트 5초 타이머(멈춤·다시 세기, 탭 숨김은 `usePageVisible`), `pathname`이 바뀌면 모두 지우기. `api`(Context용 `show`·`dismiss`, 늘 같은 객체)·`toasts`·`setHold`(토스트별 마우스·초점 멈춤) 반환. 경로 지우기는 렌더 중에 한다(effect로 하면 자식 effect가 먼저 돌아 새 화면의 마운트 토스트까지 지운다)
- `useToastContext.ts`(새): Context와 읽기 hook(제공자 밖이면 예외, `useWorkspacePollingContext`와 같은 모양)
- `useWorkspacePricesContext.ts`(새): 크기별 단가 Context
- `useWorkspaceFilter.ts`(새): URL `q`·`status` 읽기·쓰기(`replace`), 틀린 `status`만 지우기, `clear`
- `useWorkspaceList.ts`: 알림 대신 토스트(`show`), `remove`에서 `confirm` 제거, 다시 시도(`retryAction(name, action)`: 최신 목록 ref와 `busyRef`로 `availableActions`를 다시 따진다. 꺼졌으면 `info` 토스트), 만들기 성공 토스트(`notifyCreated(name)`), 사용량 보기(`useNavigate`), 옵션 `onActionStarted(name)`. `beginAction`·`handleActionError`는 문구를 만들도록 동작 종류(`stop`·`start`·`delete`·`open`)를 함께 받는다
- `useConsoleLayout.ts`: `useToasts`를 부르고 단가(`prices`)와 함께 돌려준다
- `useWorkspaceCreate.ts`: `onCreated(name)`

### `src/components/`
- `Table.module.css`(새): 가로 스크롤 영역, 고정 첫 열(최대 폭), 행·머리 모양
- `WorkspaceTable.tsx`·`.module.css`(새): 행 그리기(이름 칸 `th scope="row"` `tabIndex=-1`, 실패 사유, 배지, 요금 칸, 주 버튼, `ActionMenu`), 콜백으로 올린다
- `WorkspaceFilterBar.tsx`·`.module.css`(새): 검색칸(`TextField`), 상태 `<select>`, "N개 중 M개"
- `ActionMenu.tsx`·`.module.css`(새): 메뉴 버튼과 `role="menu"`(키보드, 바깥 클릭·스크롤·크기 변경에 닫기, Esc면 버튼으로 초점). 열면 첫 켜진 항목, 모두 꺼졌으면 첫 항목에 초점
- `Modal.tsx`·`.module.css`(새): `<dialog>` `showModal`, 제목·닫기 버튼, `cancel` 이벤트를 `onClose`로, 열 때 초점 대상 ref. 022 대화상자의 방식(StrictMode에서 두 번 열지 않기)을 따른다
- `WorkspaceDeleteDialog.tsx`(새): `Modal` + 이름 입력, 이름이 같고 삭제가 켜졌을 때만 삭제 버튼
- `ToastRegion.tsx`·`.module.css`(새): 늘 그리는 `role="status"` 영역, 토스트 항목(다음 동작·닫기 버튼, 마우스·초점으로 멈춤), `prefers-reduced-motion`
- `WorkspaceCard.tsx`·`.module.css`: 지운다
- `NoticeBar.tsx`: 바꾸지 않는다(갱신 실패 안내에 계속 쓴다)

### `src/pages/`
- `WorkspaceListPage.tsx`·`.module.css`: 카드 목록을 필터 바 + 표 + 거른 결과 없음으로 바꾼다. 동작 알림 `NoticeBar` 제거
  - 삭제 모달: 열 이름만 지역 상태로 두고, 대상 항목·삭제 켜짐은 렌더마다 `items`와 `busy`로 계산한다. 항목이 사라지면 닫고 목록 제목으로 초점. 취소로 닫으면 그 행의 `⋯` 버튼, 표에 없으면 목록 제목
  - 초점이 있던 행이 사라지는 판정(지금 47~56줄의 effect)을 `items`가 아니라 거른 뒤의 행으로 바꾼다
- `ConsoleLayoutPage.tsx`: 토스트·단가 Context 제공, `ToastRegion` 그리기. 토스트 버튼을 누른 뒤 초점을 본문 제목(`h1`)으로 먼저 옮기고 `run`을 부른다(SPEC "돌아갈 곳이 없으면 목록 제목")
- `WorkspaceCreatePage.tsx`: `onCreated(name)` 전달

### `src/App.tsx`
- 바꾸지 않는다(경로 그대로)

### 문서
- `docs/020-ui-workspace-list/spec.md`: 동작 알림·성공 알림·`confirm` 줄에 026을 가리키는 한 줄
- `docs/022-ui-workspace-create/spec.md`: "성공 알림은 따로 없다"를 026 토스트로
- `console/CLAUDE.md` 고유 모듈: `useWorkspaceList`·`NoticeBar`·`ConsoleLayoutPage`(단가·토스트 Context, `ToastRegion`, 토스트 버튼 뒤 초점은 본문 `h1` 또는 `main`) 행 고침, `useToasts`·`Modal`·`ActionMenu`·`Table.module.css`·`useWorkspaceFilter`·`useWorkspaceTable`(행 만들기, 삭제 모달 대상, 초점 규칙. 함께 고칠 곳: `WorkspaceTable`의 `data-row-name`·`registerName`·`registerMenu`) 행 추가, `WorkspaceCard` 관련 문구 제거
- `docs/getting-started.md` 화면 표, `docs/design-notes.md`, `docs/roadmap.md`

## 데이터 변경
- `localStorage`: 없음
- URL 쿼리: `/`에 `q`(검색어, 200자까지)와 `status`(필터 값) 추가. 새로 고침·북마크에 남는다. 모르는 `status`는 지우므로 값을 바꿔도 옛 URL이 깨지지 않는다

## 외부 의존성
- API: 새 호출 없음(목록·상세·중지·시작·삭제, 크기 목록은 025가 이미 부름)
- 새 패키지: 없음

## 리스크 / 확인할 것
- **기존 테스트가 많이 바뀐다**: `WorkspaceListPage.test.tsx`(카드·`confirm`·알림 줄 기준), `useWorkspaceList.test.ts`(`notice`, wrapper에 토스트 Provider 추가), `useConsoleLayout.test.ts`·`ConsoleLayoutPage.test.tsx`(토스트·단가 반환과 영역), `WorkspaceCreatePage.test.tsx`·`useWorkspaceCreate.test.ts`(`onCreated(name)`)를 고친다. 동작 흐름(처리 중, 다시 읽기, 열기 흐름, 언마운트 정리) 단언은 그대로 남겨 회귀를 막는다
- **토스트 타이머와 가짜 시계**: 멈춤·다시 세기·탭 숨김을 `vi.useFakeTimers()`로 확인한다
- **고정 첫 열**: `position: sticky`는 스크롤 영역의 `overflow`와 함께 써야 하고 배경을 칠해야 내용이 겹치지 않는다. 360px 브라우저 확인에서 본다
- **메뉴 위치**: jsdom은 크기가 0이라 위치는 브라우저 확인에서만 본다. 테스트는 역할·키보드만 본다
- **모달이 열린 동안의 토스트(받아들임)**: `showModal`은 바깥을 inert로 만들어 그 사이 도착한 토스트를 누를 수도 읽을 수도 없다. 삭제는 모달을 먼저 닫고 요청하므로 이 경우는 앞선 동작의 결과가 늦게 올 때뿐이다. 실패 토스트는 남아 있어 모달을 닫은 뒤 보인다
- **live region**: 토스트 영역이 처음부터 그려져 있는지, 토스트가 초점을 빼앗지 않는지 화면 읽기 프로그램(VoiceOver)으로 한 번 확인한다

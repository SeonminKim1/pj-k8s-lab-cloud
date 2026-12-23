# PLAN: ui-workspace-detail

SPEC: `docs/027-ui-workspace-detail/spec.md`. 레이어 순서(Page → Hook → Lib / Data)대로 적는다. 경로는 `console/` 기준이다.

## 설계 결정
| 결정 | 내용 | 버린 대안 |
|---|---|---|
| 상세의 상태는 목록 폴링 Context에서 고른다 | `useWorkspaceDetail(name)`이 `useWorkspaceList`의 `state.items`에서 이름으로 찾는다. 처음 불러오는 중·실패·갱신 실패도 같은 state를 쓴다 | 상세 API 폴링: 토큰을 반복해서 받고, 목록과 다른 시점의 상태가 보인다(SPEC) |
| 동작은 `useWorkspaceList`를 그대로 쓴다 | 상세 hook이 `useWorkspaceList({ onActionStarted, onDeleted })`를 부른다. 처리 중·다시 시도·언마운트 정리·열기 흐름을 다시 만들지 않는다 | 상세 전용 동작 hook: 같은 흐름이 두 벌이 된다 |
| 삭제 성공은 `onDeleted`로 화면에 넘긴다 | `useWorkspaceList`에 `onDeleted?: (name) => void` 옵션을 더한다. 주어지면 삭제 성공 때(다시 시도의 성공 포함) 토스트를 띄우지 않고, `refreshNow()`를 기다리지 않고 부른 뒤(레이아웃 폴링이라 화면을 떠나도 이어지고, 목록에 옛 상태가 남지 않는다) `onDeleted`를 부른다. 상세 hook은 `navigate('/', { replace: true, state: { deletedWorkspace: name } })`로 옮긴다 이동이 반영될 때까지 버튼이 다시 켜지지 않게 처리 중을 풀지 않는다(이 hook은 화면과 함께 언마운트된다. `/code-review`에서 반영) | 이동한 뒤 같은 함수에서 `show`: BrowserRouter가 위치 변경을 transition으로 늦게 반영해, 늦게 온 경로 변경이 토스트를 지운다(`useToasts`의 렌더 중 `clear`) |
| 삭제 성공 토스트는 목록 화면이 띄운다 | `useWorkspaceTable`이 처음 마운트 때 `location.state`에서 `deletedWorkspace`를 읽어(`lib/workspaceDetail.ts`의 `deletedNameFromState`로 좁힘) 026 삭제 성공 토스트를 띄우고 목록 제목에 초점을 준다. 그 뒤 같은 경로·쿼리로 `replace`해 state를 지운다(새로 고침에 다시 뜨지 않게. history state는 새로 고쳐도 남는다). 처리한 `location.key`를 ref에 두어 한 번만 처리한다(StrictMode의 두 번째 effect는 `replace`가 transition으로 늦게 반영돼 같은 state를 다시 본다) | 레이아웃에 "다음 화면 토스트" 큐: 공통 모듈이 한 화면 흐름 때문에 커진다 |
| 크기 사양은 새 Context로 준다 | `useWorkspaceSizes`가 크기 목록 전체(`ReadonlyMap<string, WorkspaceSizeOption>`)를 돌려주고, 레이아웃이 그것으로 단가 Map을 `useMemo`로 만든다. 단가 Context(`WorkspacePricesContext`)는 그대로 두고 `WorkspaceSizesContext`를 더한다 | 단가 Context를 사양 Context로 바꾸기: `priceCellOf`·`summarizeWorkspaces`와 그 테스트를 모두 고쳐야 한다. 상세에서 따로 크기 목록 부르기: 사이드바와 값이 어긋날 수 있다 |
| 이번 달 사용은 새 hook이 한 번 부른다 | `useCurrentMonthUsage()`가 마운트 때 `getUsage({ month: null })`를 부르고 `retry`만 둔다. 항목 고르기는 순수 함수(`selectMonthUsage`)다 | `useUsage` 재사용: URL `month`에 묶여 있다. 상단바 `useMonthlyTotal` 재사용: 합계만 둔다(값을 늘리면 상단바가 다시 그려질 이유가 는다) |
| 복사는 별도 hook과 data 래퍼 | `data/clipboardClient.ts`가 `navigator.clipboard`를 감싸고, `useWorkspaceCopy`가 URL·토큰 복사의 요청·취소·토스트를 맡는다. 처리 중은 이 hook의 `copyingToken`만이다(SPEC "복사 중에는 토큰 복사 버튼만 끈다"). 404면 목록을 다시 부를 때까지 `copyingToken`을 유지한다(`useWorkspaceList`와 같다) | `useWorkspaceList`에 넣기: 그 hook의 처리 중(busy)은 모든 동작 버튼을 끄므로 SPEC과 다르다 |
| 토큰 복사는 Promise를 담은 `ClipboardItem` | 클릭 핸들러 안에서 바로 `clipboard.write([new ClipboardItem({ 'text/plain': 토큰 Blob의 Promise })])`를 부른다. Safari는 await 뒤의 쓰기를 유저 동작이 아니라며 막는다. `ClipboardItem`이 없으면 상세를 받은 뒤 `writeText`로 쓴다(그때 막히면 `CLIPBOARD_WRITE_FAILED`). 토큰이 null이면 Blob Promise를 `WORKSPACE_TOKEN_NOT_READY`로 거절해 클립보드에 아무것도 쓰지 않는다. 실패 원인은 상세 Promise의 결과를 따로 보고 가른다(상세 실패·토큰 없음·취소면 그 결과, 성공했는데 쓰기 실패면 `CLIPBOARD_WRITE_FAILED`). `write`의 거절 사유는 브라우저마다 달라 쓰지 않는다. `ClipboardItem`은 있지만 Promise 값을 못 받는 옛 브라우저는 `CLIPBOARD_WRITE_FAILED`로 받아들인다 | 상세를 미리 받아 두기: 토큰을 화면 상태에 둬야 한다(PRD에서 버림) |
| 동작 영역을 컴포넌트로 뺀다 | 표 행의 주 버튼 + `⋯` 메뉴를 `WorkspaceActions`로 빼서 표와 상세 머리가 함께 쓴다. 표의 동작은 그대로다 | 상세에 다시 쓰기: 배치·버튼 이름 규칙이 두 군데가 된다 |
| 사이드바 메뉴 표시는 hook이 정한다 | `useConsoleLayout`이 `workspaceMenuCurrent(pathname)`으로 `aria-current` 값을 정해 `AppSidebar`에 넘긴다. 목록(`/`)은 `page`, 상세(`/workspaces/...`)는 그 메뉴 아래 화면이라 `true`, 그 밖은 null이다(T4에서 boolean 대신 값으로 바꿈. 컴포넌트가 경로를 판단하지 않는다). `NavLink`의 `end`로는 `/`와 `/workspaces/*`를 함께 표시할 수 없다 | `NavLink`의 `end` 빼기: `/usage`에서도 표시된다 |

## 변경 파일
### `src/types/`
- `workspace.ts`: `WorkspaceDetailView`(머리·개요·접속에 그릴 값: 표시 상태, 실패 문구, 요금 칸, 사양 문구, 만든 시각 문구, URL, 동작 `RowActions`, 토큰 복사 켜짐)
- `usage.ts`: `MonthUsageSelection`(`none` / `one`(사용 시간 ms, 금액 문자열) / `ambiguous`)
- `toast.ts`: 바뀌지 않음

### `src/errors/`
- `AppError.ts`: `WORKSPACE_TOKEN_NOT_READY`, `CLIPBOARD_WRITE_FAILED`(콘솔 전용. `SERVER_ERRORS`에는 넣지 않는다)

### `src/data/`
- `clipboardClient.ts`(새): `writeClipboardText(text)`, `writeClipboardTextFrom(load)`(클립보드가 없으면 `load`를 부르지 않는다. 쓰지 못할 토큰을 받아 오지 않기 위해서다. `ClipboardItem`이 있으면 `load()`의 Promise 그대로, 없으면 기다린 뒤 `writeText`). 지원 안 함·거절은 `AppError(CLIPBOARD_WRITE_FAILED)`
- `workspaceRepository.ts`: 바뀌지 않음(`getWorkspace` 재사용)

### `src/lib/`
- `workspaceDetail.ts`(새): `toDetailView({ ws, prices, sizes, busy, copyingToken })`, `selectMonthUsage({ workspaces, name, createdAt })`(UTC 날짜 `toISOString().slice(0, 10)`과 `last_date` 문자열 비교), `deletedNameFromState(state: unknown)`, `workspaceMenuCurrent(pathname)`, `workspaceDetailPath(name)`(`encodeURIComponent`)
- `workspaceToast.ts`: 동작에 `copyUrl`·`copyToken` 추가(성공 문구, 실패 문구의 동작 이름 "접속 URL 복사"·"토큰 복사", 다시 시도 없음). `retrySkippedToast` 문구를 "지금 상태를 확인해 주세요."로
- `workspaceSummary.ts`: `pricesBySize`는 그대로(레이아웃이 사양 Map에서 다시 쓴다)

### `src/hooks/`
- `useWorkspaceList.ts`: 옵션 `onDeleted` 추가, 삭제 성공 토스트를 띄우는 `notifyDeleted(name)` 추가(목록 화면이 이동 뒤에 부른다)
- `useWorkspaceSizes.ts`: 크기 목록 전체 Map을 돌려준다
- `useWorkspaceSizesContext.ts`(새): 사양 Context. 제공자 밖이면 예외(단가 Context와 같은 방식)
- `useConsoleLayout.ts`: 단가 Map을 사양 Map에서 `useMemo`, `workspaceMenuCurrent` 계산
- `useCurrentMonthUsage.ts`(새): 이번 달 사용 요청·취소·401·`retry`
- `useWorkspaceCopy.ts`(새): `copyUrl(name, url)`, `copyToken(name)`, `copyingToken`. 언마운트 때 토큰 요청 취소, 결과 토스트, 404면 `refreshNow`
- `useWorkspaceDetail.ts`(새): 상세 화면 hook(page가 부르는 하나). 화면 상태, `WorkspaceDetailView`, 이번 달 사용 선택, 삭제 모달 대상(026과 같은 렌더 중 닫기), 초점(동작 시작 → 제목, 취소 → `⋯` 버튼, 항목이 사라짐 → 제목), 삭제 성공 이동
- `useWorkspaceTable.ts`: 이름 칸 초점 대상을 링크로, 처음 마운트 때 `deletedWorkspace` 처리

### `src/components/`
- `WorkspaceActions.tsx`(새): 주 버튼 + `⋯` 메뉴(`WorkspaceTable`에서 옮김)
- `WorkspaceTable.tsx`: 이름을 `Link`로, 동작 칸은 `WorkspaceActions`
- `PriceText`: `WorkspaceTable.tsx` 안의 것을 `components/PriceText.tsx`로 빼서 상세 개요도 쓴다
- `WorkspaceOverview.tsx`(새): 개요 `<dl>`
- `WorkspaceAccessPanel.tsx`(새): URL과 두 복사 버튼
- `WorkspaceMonthUsage.tsx`(새): 이번 달 사용(불러오는 중·실패·세 경우)
- `AppSidebar.tsx`: Workspace 메뉴의 지금 화면 표시를 prop으로

### `src/pages/`
- `WorkspaceDetailPage.tsx`(새) + `.module.css`: 머리(`PageHeader`, 배지, `WorkspaceActions`), 실패 안내, 갱신 실패 `NoticeBar`, 카드 세 개(넓은 화면 두 열), 찾을 수 없음, 삭제 모달
- `ConsoleLayoutPage.tsx`: `WorkspaceSizesContext` 제공

### `src/App.tsx`
- `<Route path="/workspaces/:name" element={<WorkspaceDetailPage />} />`(레이아웃 아래, 지연 로딩 아님. 무거운 의존성이 없다)
- 상세 page는 주소의 이름을 `key`로 안쪽 화면을 다시 마운트한다. 같은 라우트에서 이름만 바뀌면(`/workspaces/a` → `/workspaces/b`) hook이 그대로 살아 모달 대상·진행 중인 복사·삭제 요청이 다음 이름에 남기 때문이다(T7 리뷰)

### 문서
- `console/CLAUDE.md` 고유 모듈: `useWorkspaceList`(`onDeleted`), `useWorkspaceSizes`·사양 Context, `useWorkspaceCopy`·`clipboardClient`, `useWorkspaceDetail`, `WorkspaceActions`
- `docs/025-ui-console-layout/spec.md`·`docs/026-ui-workspace-table/spec.md`: SPEC "다른 기능에 넘기는 규칙"대로 한 줄씩
- `docs/getting-started.md` 화면 표, `docs/roadmap.md`, `docs/design-notes.md`

## 데이터 변경
- 없음(`localStorage` 형식 그대로). `location.state`에 `{ deletedWorkspace: string }`을 한 번 싣고 목록 화면이 지운다.

## 외부 의존성
- 새 패키지 없음. 브라우저 API `navigator.clipboard`(`write`·`writeText`), `ClipboardItem`. 보안 출처(HTTPS·localhost)에서만 있다. 배포는 HTTPS다.

## 리스크 / 확인할 것
- **토큰 복사의 브라우저 차이**: Chrome·Safari에서 실제로 복사되는지, 토큰이 null일 때 클립보드를 건드리지 않는지 브라우저에서 확인한다. jsdom에는 클립보드가 없어 테스트는 `clipboardClient`를 가짜로 바꾼다.
- **삭제 이동과 토스트**: 상세에서 삭제 → 목록에 성공 토스트가 남는지, 새로 고침에 다시 뜨지 않는지 브라우저에서 확인한다.
- **`useWorkspaceFilter`와 state 지우기**: 목록 화면이 state를 지우는 `replace`는 표시 없는 URL 변경이라 조건을 URL 값으로 다시 맞춘다. 같은 쿼리를 그대로 쓰므로 값은 바뀌지 않는다. 테스트로 확인한다.
- **026 문구 변경**: `retrySkippedToast` 문구를 확인하는 기존 테스트를 함께 고친다.

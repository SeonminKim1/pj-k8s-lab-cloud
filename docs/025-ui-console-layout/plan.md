# PLAN: ui-console-layout

SPEC: `docs/025-ui-console-layout/spec.md`.

## 핵심 설계

### 목록 폴링과 동작을 두 hook으로 나눈다 (2026-12-23 유저 결정)
지금 `useWorkspaceList`는 폴링과 동작(중지·시작·삭제·열기)을 함께 들고 있다. SPEC은 폴링은 레이아웃이 계속하고, 동작·알림은 목록 화면을 떠나면 정리하라고 한다. 수명이 달라 둘로 나눈다.

| hook | 위치(누가 부르나) | 상태 | 수명 |
|---|---|---|---|
| `useWorkspacePolling` | 레이아웃(`useConsoleLayout` 안) | `load`·`items`·`loadError`·`refreshFailed` | 로그인 필요 화면에 있는 동안 |
| `useWorkspaceList` | 목록 화면 | `busy`·`notice` | 목록 화면에 있는 동안 |

- `useWorkspacePolling`은 지금 hook의 폴링 부분(예약, 취소, 탭 숨김, `retry`, `reload`)을 그대로 옮긴다. 동작이 새 목록을 기다릴 수 있게 지금의 `refresh`(돌려준 promise가 새 목록 반영 뒤 끝남)를 `refreshNow`로 내놓는다.
- **`refreshNow`는 처음 불러오기가 성공하기 전에는 아무것도 하지 않고 끝난다**: 지금 `refresh`는 그 조건을 보지 않고, 동작이 목록이 보인 뒤에만 생긴다는 전제에 기댄다. Context로 이후 화면에 열면 전제가 깨질 수 있어 함수 안에서 막는다. 처음 불러오기와 `retry`는 내부 함수를 쓴다.
- `useWorkspaceList`는 동작 흐름(`beginAction`, 열기의 빈 탭, 언마운트 정리)만 갖고, 폴링은 안에서 `useWorkspacePollingContext()`로 읽는다(page가 hook 하나만 부르게. 스택 규칙). 다음 세 곳에서 `polling.refreshNow()`를 기다린 뒤 처리 중을 푼다(지금과 같은 순서): 동작 성공 뒤, `WORKSPACE_NOT_FOUND` 처리, 열기의 접속 준비 중(`WORKSPACE_ACCESS_NOT_READY`). 콜백의 의존성은 안정된 `polling.refreshNow`만 둔다(`polling` 객체 전체를 넣으면 폴링마다 동작 콜백이 새로 만들어진다). 목록·불러오기 상태는 폴링에서 읽어 지금과 같은 모양의 `state`로 돌려준다.
- **대안**: hook을 통째로 레이아웃에 두고 화면이 떠날 때 정리 함수를 부르는 방법은 버렸다. 목록 화면만 쓰는 동작 상태를 레이아웃이 들고, 화면이 정리를 잊으면 SPEC을 어긴다.

### 공유는 React Context로 한다
- `WorkspacePollingContext`(`hooks/useWorkspacePollingContext.ts`. Context와 읽는 hook을 한 파일에 두어 hook 파일 이름 규칙을 따른다)에 `useWorkspacePolling`의 결과를 담는다. 레이아웃이 제공하고, 목록 화면과 이후 화면(`ui-workspace-table`, `ui-workspace-detail`)이 `useWorkspacePollingContext()`로 읽는다. 제공자가 없으면 예외를 던진다(개발 실수를 바로 드러낸다).
- **대안**: react-router의 `<Outlet context>`는 사이드바(레이아웃 자신)와 화면이 다른 경로로 읽게 되고, 화면 테스트마다 라우트를 꾸며야 한다. Context는 테스트에서 제공자 하나로 감싸면 된다. 상태 라이브러리는 공유 값이 이것 하나라 들이지 않는다(스택 파일 "여러 화면이 공유하는 상태").
- 값은 폴링마다 바뀌어 읽는 쪽이 모두 다시 그린다. 읽는 쪽이 사이드바와 지금 화면뿐이라 받아들인다.

### 레이아웃의 나머지 데이터는 작은 hook 하나씩
| hook | 하는 일 | 다시 부르는 때 |
|---|---|---|
| `useWorkspaceSizes` | 크기 목록 → `size`별 단가 `Map` 또는 null | 처음, 그리고 실패한 상태에서 `pathname`이 바뀔 때. 성공하면 다시 부르지 않는다 |
| `useMonthlyTotal` | `getUsage({ month: null })` → `{ month, amount }` 또는 null | 처음과 `pathname`이 바뀔 때. 새 요청은 옛 요청을 취소. 실패·다시 부르는 중에는 직전 값 유지 |
| `useSidebarDisclosure` | 좁은 화면 펼침 상태, 토글, Esc 닫기(초점을 메뉴 버튼으로), `pathname`이 바뀌면 닫기, 768px 이상이 되면 닫기(`matchMedia` 구독) | |
| `useConsoleLayout` | 위 hook들과 `useCurrentUser`, `useWorkspacePolling`을 묶고 요약(`summarizeWorkspaces`)을 계산한다. 레이아웃 page가 부르는 hook 하나(스택 규칙: page는 hook 하나) | |

- 401은 모든 hook이 catch에서 `useAuthFailure`를 먼저 부른다(`useCurrentUser`와 같은 순서).
- Esc는 전역 keydown이 아니라 사이드바와 메뉴 버튼의 `onKeyDown`에서 받는다. 초점이 그 안에 있을 때만 닫혀 만들기 대화상자의 Esc와 겹치지 않는다(SPEC).

### 브레드크럼·페이지 머리는 각 화면이 그린다
`PageHeader`(브레드크럼 항목, 제목, 제목 ref, 오른쪽 동작)를 화면이 쓴다. 제목·동작·초점 대상이 화면마다 달라 레이아웃이 알 필요가 없다(SPEC "브레드크럼과 페이지 머리").

## 변경 파일

### `src/types/`
- `workspace.ts`: `WorkspaceSummary` 추가(`total`, `running`, `pricePerHour: number | null`).
- `usage.ts`: `MonthlyTotal` 추가(`month`, `amount`). `useMonthlyTotal`과 `AppTopBar`가 함께 쓴다.

### `src/errors/`
- 없음(새 `ErrorCode` 없음).

### `src/data/`
- 없음. `listWorkspaces`, `listWorkspaceSizes`, `getUsage`, `getMe`를 그대로 쓴다.

### `src/lib/`
- `workspaceSummary.ts`(새): `summarizeWorkspaces({ items, prices })`. 실행 중은 `status === 'running'`, 단가를 모르면(`prices` null 또는 없는 `size`) `pricePerHour` null. 테스트: 빈 목록, 실행 0개, 중지 중 포함, `pending`·`deleting`·`unknown` 제외, 전체 개수에 `deleting`·`unknown` 포함, 모르는 크기, `prices` null.
- `usageFormat.ts`: `formatMonthUsageLabel(month)`("12월 사용") 추가. 테스트 추가.
- `workspaceListReducer.ts`: 폴링 상태(`load`·`items`·`loadError`·`refreshFailed`)와 그 동작(`loaded`·`loadFailed`·`refreshFailed`·`retry`)을 새 `workspacePollingReducer.ts`로 옮긴다. 남는 것은 `busy`·`notice`. 테스트도 나눠 옮긴다.

### `src/hooks/`
- `useWorkspacePolling.ts`(새)와 `useWorkspacePollingContext.ts`(새: Context, 제공자가 없으면 예외).
- `useWorkspaceList.ts`: 폴링을 빼고 Context에서 읽는다. 반환 모양(`state`, `retry`, `reload`, 동작 함수)은 목록 page가 바꾸지 않게 유지한다(`state`는 폴링 상태와 동작 상태를 합친 값).
- `useWorkspaceList.test.ts`: 폴링 시험은 `useWorkspacePolling.test.ts`로 옮긴다(옮기기 전후 시험 이름 목록을 비교). 동작 시험은 감싸개로 돌린다: 바깥 컴포넌트가 실제 `useWorkspacePolling`으로 Context를 제공하고, 안쪽 자식만 켜고 끌 수 있게 해서 그 자식이 `useWorkspaceList`를 부른다. 그래야 "목록 화면만 언마운트"를 따로 검사한다. 기존 "동작 중 언마운트" 시험도 이 구조로 옮기고, 새로 "목록 화면 언마운트 뒤에도 폴링이 이어짐"과 "처음 불러오기 전 `refreshNow`는 요청하지 않음"을 더한다.
- `useWorkspaceSizes.ts`·`useMonthlyTotal.ts`·`useSidebarDisclosure.ts`·`useConsoleLayout.ts`(새)와 테스트.

### `src/components/`
- `AppTopBar.tsx`(새): 메뉴 버튼(좁은 화면), 브랜드 표시·제품 이름, 이번 달 금액.
- `AppSidebar.tsx`(새): 메뉴(`NavLink`, 개수), 요약 패널("실행 현황", 다시 시도), 계정(이메일·다시 시도·로그아웃). 아이콘은 같은 파일의 작은 SVG(`aria-hidden`).
- `PageHeader.tsx`(새): 브레드크럼(`nav aria-label="위치"`)과 `h1`(`tabIndex=-1`, ref, `titleId`), 오른쪽 동작 자리. 목록 `section`의 `aria-labelledby="workspace-list-title"`가 `titleId`를 가리킨다.
- `UsageMonthNav.tsx`: 달 제목을 `h1`에서 글자로 바꾸고 `titleRef`를 뺀다.
- `AppHeader.tsx`·`AppHeader.module.css`: 지운다(사이드바·상단바가 대신한다).
- 각 컴포넌트의 `.module.css`. 768px 경계는 미디어 쿼리에 숫자로 적는다(CSS 변수는 미디어 쿼리에 쓸 수 없다). 색은 디자인 값만.

### `src/pages/`
- `ConsoleLayoutPage.tsx`: `useConsoleLayout` 하나를 부르고 건너뛰기 링크, `AppTopBar`, `AppSidebar`, `<main tabIndex=-1>`, Context 제공자, `<Outlet />`을 조립한다. 테스트 다시 씀: 메뉴 `aria-current`, 요약 상태 표의 다섯 행(크기 목록 실패 때 요금 없이 개수만 포함), 요약 "다시 시도" 뒤 초점이 "실행 현황"으로, 금액(성공·실패·직전 값 유지·쿼리만 바뀌면 다시 부르지 않음), 좁은 화면 토글·Esc·경로 이동으로 닫힘, 건너뛰기 링크, 계정.
- `WorkspaceListPage.tsx`: 지금처럼 `useWorkspaceList` 하나만 부른다. 머리를 `PageHeader`로(제목 "Workspace", 동작 "만들기").
- `UsagePage.tsx`: `PageHeader`(제목 "사용량", 동작 `UsageMonthNav`). "다시 시도" 뒤 초점을 `PageHeader`의 `h1`으로.
- 테스트: `WorkspaceListPage.test.tsx`는 이미 `useWorkspaceList`를 mock하므로 제목 이름만 고치고, 갱신 실패 상태로 들어올 때 안내가 보이는 시험을 더한다. `UsagePage.test.tsx`는 `h1` 이름과 "다시 시도" 뒤 초점 대상을 고친다.

### `src/App.tsx`
- 라우트 구조는 그대로다. `App.test.tsx`의 제목 이름("내 workspace" → "Workspace")을 고친다.

### `src/test/`
- `setup.ts`: jsdom에 없는 `matchMedia` 대체(기본은 넓은 화면, 테스트가 바꿀 수 있게).

### 문서
- `console/CLAUDE.md` 고유 모듈: `AppHeader` 행 삭제, `ConsoleLayoutPage`·`useWorkspaceList` 행 수정, `useWorkspacePolling`·`PageHeader`·`AppSidebar` 행 추가.
- `docs/020-ui-workspace-list/spec.md` "공통 머리글", `docs/023-ui-usage/spec.md` "공통 머리글 수정": 이 기능을 가리키는 한 줄로.
- `docs/design-notes.md`: 폴링을 레이아웃으로 올리며 수명을 나눈 결정. 맨 위 "한눈에 보기"에도 한 줄.
- `docs/roadmap.md`: 체크와 현재 상태.
- `docs/getting-started.md` 화면 표: 경로가 바뀌지 않아 설명만 확인한다.

## 데이터 변경
- 없음. `localStorage` 키와 형식을 바꾸지 않는다.

## 외부 의존성
- 새 패키지 없음. 호출하는 API는 모두 있다(`GET /workspaces`, `/workspace-sizes`, `/usage`, `/users/me`).

## 리스크 / 확인할 것
- **폴링 테스트 옮기기**: 927줄 테스트를 두 파일로 나누며 시험을 빠뜨리기 쉽다. 옮기기 전과 뒤의 시험 이름 목록을 비교한다.
- **동작과 폴링의 순서**: 동작 성공 → `refreshNow` → 새 목록 반영 → 처리 중 해제 순서가 hook 경계를 넘는다. 옛 상태로 버튼이 잠깐 다시 켜지지 않는지 기존 시험으로 확인한다.
- **StrictMode 두 번 마운트**: 레이아웃 hook이 늘어 요청이 두 번 갔다 취소된다. 개발 모드에서만이고 지금 목록과 같은 성질이다.
- **사용량 page 장식 규칙**: 사이드바 아이콘(`aria-hidden`)이 `UsagePage.test.tsx`의 차트 판단에 섞이지 않는지 본다. page 테스트는 레이아웃 없이 렌더하므로 섞이지 않을 것이다.
- **요청 수**: 레이아웃이 처음 열리면 내 정보·목록·크기·사용량 네 요청이 나간다(지금은 내 정보·목록 두 개). 화면 이동마다 사용량 하나가 더 나간다. 브라우저 Network 탭에서 목록 요청이 하나뿐인지 확인한다.

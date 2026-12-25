# PLAN: ui-workspace-list

## 설계 결정
| 결정 | 근거 | 버린 대안 |
|---|---|---|
| **목록 화면 상태는 순수 reducer 하나**(`lib/workspaceListReducer.ts`)에 모은다. 처음 불러오기·갱신 실패·알림·항목별 처리 중이 한 상태다 | 폴링 결과, 동작 시작·끝, 알림이 같은 상태를 고친다. reducer로 두면 hook 없이 전이를 테스트한다(`authFormReducer`와 같은 방식) | 값마다 `useState`: 폴링 응답과 동작 결과가 겹칠 때 규칙이 흩어진다 |
| **표시 상태·버튼·폴링 주기는 순수 함수**(`lib/workspaceStatus.ts`)로 둔다. SPEC "표시 상태"·"버튼"·"상태 갱신" 표를 위에서부터 옮긴다 | 표가 곧 규칙이라 표의 행마다 테스트한다. component는 결과만 그린다 | component 안에서 판단: 레이어 규칙 위반, 테스트가 렌더에 묶인다 |
| **흐름 hook은 `useWorkspaceList` 하나**로 목록·폴링·중지·시작·삭제·열기를 맡는다. 탭 보임 여부만 `usePageVisible`로 뺀다 | 동작이 모두 같은 상태(처리 중, 알림)를 쓰고, 성공하면 같은 목록 다시 부르기를 한다. hook을 나누면 둘 사이에 상태를 주고받아야 한다 | 폴링 hook과 동작 hook 분리: 동작 성공 뒤 즉시 다시 부르기를 위해 서로를 알아야 한다 |
| **폴링은 `setTimeout` 연쇄**로 한다. 응답이 온 뒤 다음 요청을 예약하고, 새 목록 요청은 진행 중인 요청을 abort한다 | SPEC "요청이 겹쳐 쌓이지 않는다", "늦게 온 옛 응답이 새 결과를 덮지 않는다" | `setInterval`: 느린 응답 위에 요청이 쌓인다. 요청 번호 비교: abort가 있으면 필요 없다 |
| **`window.open`·`window.confirm`은 hook에서 부른다** | 둘 다 흐름의 일부(열기 순서, 삭제 전 확인)라 hook 테스트에서 `vi.spyOn`으로 확인한다. `window.open`은 클릭 핸들러 안에서 await 전에 불러야 하므로, page가 hook 함수를 동기로 부른다 | `data/browserWindow.ts` 래퍼: 외부 SDK가 아니라 표준 API 두 개라 감쌀 이유가 약하다 |
| **공통 머리글은 레이아웃 라우트의 page**(`pages/ConsoleLayoutPage.tsx`)가 `useCurrentUser`를 부르고 `components/AppHeader`와 `<Outlet />`을 그린다 | components는 흐름 hook을 부를 수 없다. 레이아웃 라우트로 두면 `ui-usage`도 그 아래에 들어간다(SPEC 넘김 규칙) | 화면마다 머리글을 넣기: 빠뜨리기 쉽고 `/users/me`를 화면마다 다시 부른다 |
| **응답 모양은 repository가 좁힌다**. 필수 필드의 타입이 틀리면 `UNKNOWN_ERROR`, `status`·`desired_state`가 모르는 문자열이면 `'unknown'`으로 둔다 | SPEC: 모양이 틀리면 전체가 에러, 모르는 값은 그 항목만 "알 수 없음" | 모르는 값도 에러: 서버가 상태를 하나 더하면 목록 전체가 안 보인다 |

## 변경 파일

### `src/types/`
| 파일 | 변경 |
|---|---|
| `workspace.ts` (새) | `WorkspaceStatus`(`'pending' \| 'running' \| 'stopped' \| 'failed' \| 'deleting' \| 'unknown'`), `DesiredState`(`'running' \| 'stopped' \| 'unknown'`), `Workspace { name, type, size, desiredState, status, reason, url, createdAt }`(시각은 `Date`), `WorkspaceDetail = Workspace & { token: string \| null }`, `DisplayStatus`(SPEC 표시 상태 7개 + `'unknown'`), `WorkspaceAction`(`'open' \| 'stop' \| 'start' \| 'delete'`) |

### `src/errors/`
| 파일 | 변경 |
|---|---|
| `AppError.ts` | 서버 code `WORKSPACE_NOT_FOUND`(`SERVER_ERRORS`에도), 콘솔 전용 `WORKSPACE_REFRESH_FAILED`, `POPUP_BLOCKED`, `WORKSPACE_ACCESS_NOT_READY`. 문구는 SPEC 에러 케이스 표 |

### `src/data/`
| 파일 | 변경 |
|---|---|
| `workspaceRepository.ts` (새) | `listWorkspaces(token, signal): Workspace[]`, `getWorkspace(name, token, signal): WorkspaceDetail`, `stopWorkspace`·`startWorkspace(name, token, signal): void`(200 본문은 쓰지 않으므로 `readBody: false`), `deleteWorkspace(name, token, signal): void`(204, `readBody: false`). 경로의 이름은 `encodeURIComponent`. 응답 항목을 `Workspace`로 좁힌다(`created_at`이 날짜로 읽히지 않으면 `UNKNOWN_ERROR`) |

- 중지·시작 응답을 읽지 않는 이유: 화면은 응답 항목으로 고치지 않고 목록을 다시 부른다(`console/CLAUDE.md` "서버 결과를 기준으로 그린다"). 본문을 읽다 끊겨도 요청은 반영됐다.

### `src/lib/`
| 파일 | 변경 |
|---|---|
| `workspaceStatus.ts` (새) | `toDisplayStatus(ws): DisplayStatus`(SPEC 표시 상태 표), `isTransitioning(status: DisplayStatus): boolean`, `availableActions(ws, busy: boolean): Record<WorkspaceAction, 'hidden' \| 'disabled' \| 'enabled'>`(SPEC 버튼 표. 처리 중이면 보이는 버튼을 모두 `disabled`, `unknown`이면 모두 `disabled`), `failureMessage(reason: string \| null): string`(SPEC 실패 사유 문구), `nextPollDelayMs(items): number`(5초·30초. `unknown`은 바뀌는 중이 아니라 30초) |
| `notebookUrl.ts` (새) | `buildNotebookUrl(detail): string \| null`. 상태가 실행 중이 아니거나 `token`·`url`이 없거나 `http(s)://`가 아니면 null. 아니면 `{url}lab?token={encodeURIComponent(token)}`. hook이 null의 이유를 고를 수 있게 `notebookUrlProblem(detail): 'not_ready' \| 'invalid_url' \| null`을 함께 둔다 |
| `dateFormat.ts` (새) | `formatLocalDateTime(date: Date): string`(`YYYY-MM-DD HH:mm`, 실행 환경 시간대) |
| `workspaceListReducer.ts` (새) | 상태 `{ load: 'loading' \| 'failed' \| 'ready', items, loadError, refreshFailed, notice, busy: readonly string[] }`, 액션 `loaded`, `loadFailed`, `refreshFailed`, `retry`, `actionStarted(name)`, `actionFinished(name)`, `notify(error)`, `dismissNotice` |

### `src/hooks/`
| 파일 | 변경 |
|---|---|
| `usePageVisible.ts` (새) | `document.visibilityState`를 구독해 boolean을 돌려준다(`visibilitychange` 해제는 cleanup) |
| `useWorkspaceList.ts` (새) | reducer + 목록 불러오기 + 폴링 + 동작. 돌려주는 것: `state`, `retry`, `dismissNotice`, `stop(name)`, `start(name)`, `remove(name)`, `open(name)`. 아래 "useWorkspaceList 흐름" |

**useWorkspaceList 흐름**
- **토큰**: 요청마다 `sessionRepository.read(Date.now())`. 없으면 요청 없이 `handleAuthFailure(new AppError(AUTH_INVALID_TOKEN))`(`useCurrentUser`와 같다). 모든 catch는 `handleAuthFailure`를 먼저 부른다.
- **목록 불러오기** `refresh()`: 진행 중인 목록 요청을 abort하고 타이머를 지운 뒤 요청한다. 성공 → `loaded`, 실패 → 처음이면 `loadFailed`, 이후면 `refreshFailed`. 끝나면 첫 성공 이후이고 탭이 보일 때만 다음 요청을 예약한다(성공이면 받은 `items`로, 실패면 마지막 `items`로 `nextPollDelayMs`).
  - 응답 콜백 안에서는 렌더 값(`state`)을 읽지 않는다. 방금 보낸 `dispatch`가 아직 반영되지 않아 첫 성공에서 `loading`이 읽혀 폴링이 시작되지 않는다. 첫 성공 여부(`hasLoadedRef`), 마지막 목록(`itemsRef`), 탭 보임(`visibleRef`)은 ref로 읽는다.
  - `refresh`는 동작 성공, 다시 시도, 탭이 다시 보일 때처럼 이벤트 핸들러에서도 불리므로 `useEffectEvent`가 아니라 `useCallback`(의존성 없음, ref만 읽음)으로 둔다.
- **탭 보임**: `usePageVisible`이 false가 되면 타이머를 지운다(진행 중 요청은 두고, 끝나도 예약하지 않는다). true가 되면 `ready`일 때 바로 `refresh()`.
- **동작** `stop`·`start`·`remove`: 그 이름이 `busy`면 무시한다(ref로도 막는다, `useAuthForm`의 `submittingRef`와 같은 이유). `remove`는 먼저 `window.confirm`. `actionStarted` → 요청 → 성공하면 `refresh()`, `WORKSPACE_NOT_FOUND`면 `notify` + `refresh()`, 그 밖은 `notify` → `actionFinished`.
- **열기** `open(name)`: busy 확인과 세션 읽기를 먼저 동기로 끝낸다(토큰이 없으면 빈 탭을 열지 않고 인증 실패 처리). 이어서 await 전에 `window.open('about:blank', '_blank')`. null이면 `notify(POPUP_BLOCKED)`로 끝. 아니면 `tab.opener = null`, `actionStarted` → `getWorkspace` → `buildNotebookUrl`이 값을 주면 `tab.location.href = url`, 아니면 `tab.close()`와 SPEC 열기 결과 표의 알림(필요하면 `refresh()`). 실패도 `tab.close()`. 토큰과 상세는 이 함수의 지역 변수로만 둔다.
- **정리**: 언마운트 cleanup에서 타이머를 지우고, 목록 요청과 동작마다 만든 `AbortController`(ref의 Set)를 모두 abort하고, 열려 있는 빈 탭(ref)을 닫는다. 결과는 `signal.aborted`로 버린다.
- `handleAuthFailure`는 경로가 바뀌면 새로 만들어진다. 안정된 `refresh`가 최신 값을 쓰도록 ref(`authFailureRef`)에 담아 렌더마다 갱신한다. `useEffectEvent`는 effect 안에서만 부를 수 있어 이벤트 핸들러에서도 불리는 이 흐름에는 쓰지 않는다.
- **StrictMode**: 마운트 effect는 setup에서 처음 불러오기를 시작하고 cleanup에서 모두 정리한다. cleanup이 세우는 ref(abort한 controller, 타이머)는 setup에서 다시 초기화한다(개발 모드의 두 번째 마운트에서 폴링이 이어지게).

### `src/components/`
| 파일 | 변경 |
|---|---|
| `AppHeader.tsx`, `.module.css` (새) | 제품 이름, 이메일 또는 "다시 시도", 로그아웃. props: `user` 상태, `onRetry`, `onLogout` |
| `WorkspaceCard.tsx`, `.module.css` (새) | 이름, 크기, `StatusBadge`, 실패 사유, 만든 시각, 버튼 네 개. props로 표시 값과 버튼 상태(`hidden`/`disabled`/`enabled`)와 콜백을 받는다. `aria-label`은 SPEC "반응형·접근성" |
| `StatusBadge.tsx`, `.module.css` (새) | 표시 상태 → 글자와 색 |
| `NoticeBar.tsx`, `.module.css` (새) | `role="status"` 한 줄 알림과 선택적 닫기 버튼(동작 알림, 갱신 실패 안내가 함께 쓴다) |

### `src/pages/`
| 파일 | 변경 |
|---|---|
| `ConsoleLayoutPage.tsx`, `.module.css` (새) | `useCurrentUser` → `AppHeader` + `<main><Outlet /></main>` |
| `WorkspaceListPage.tsx`, `.module.css` (새) | `useWorkspaceList` → 화면 상태별로 그린다. 항목마다 `toDisplayStatus`·`availableActions(ws, busy.includes(name))`의 결과를 카드에 넘긴다(판단은 lib). 카드의 `onOpen`은 `() => open(name)`으로 await 없이 넘겨 클릭 핸들러 안에서 `window.open`이 동기로 불리게 한다 |
| `HomePage.tsx`, `HomePage.module.css`, `HomePage.test.tsx` (삭제) | 머리글은 `ConsoleLayoutPage`, 본문은 `WorkspaceListPage`로 옮긴다 |

### `src/App.tsx`
- `RequireAuth` 아래에 `ConsoleLayoutPage` 레이아웃 라우트를 두고 그 아래 `/` → `WorkspaceListPage`.

### 테스트
| 파일 | 내용 |
|---|---|
| `lib/workspaceStatus.test.ts` | 표시 상태: status 5개 × desired 2개의 10조합과 `unknown` 값. 버튼 표의 행마다(삭제 중, 중지 중의 열기 끔, `url` 없음, 처리 중이면 모두 끔, `unknown`이면 모두 끔). 실패 사유 6개와 모르는 값·null. 폴링: 빈 목록 30초, 바뀌는 중 하나라도 있으면 5초, 실패·`unknown`만 있으면 30초 |
| `lib/notebookUrl.test.ts` | 정상(토큰 인코딩, `url` 끝의 `/`), `token` null, `url` null, `javascript:`·상대 경로, 상태가 실행 중이 아님(`desired_state` stopped 포함) |
| `lib/dateFormat.test.ts` | 한 자리 월·일·시·분의 0 채움 |
| `lib/workspaceListReducer.test.ts` | 처음 실패 → 다시 시도 → 성공, 성공 뒤 갱신 실패는 목록 유지, 다음 성공이 안내를 지움, 항목별 처리 중 시작·끝, 알림 바뀜·닫기 |
| `errors/AppError.test.ts` | `workspace_not_found` 매핑 추가, 콘솔 전용 code 3개는 서버 응답으로 매핑하지 않음 |
| `data/workspaceRepository.test.ts` | 가짜 `fetch`: 목록 모양 좁히기(필드 누락·타입 다름 → `UNKNOWN_ERROR`, 모르는 status → `'unknown'`), 상세 `token`, 이름 인코딩, 중지·시작·삭제의 메서드·경로·`readBody: false` |
| `hooks/useWorkspaceList.test.ts` | `renderHook` + 라우터 harness, repository `vi.mock`, `vi.useFakeTimers()`. 처음 실패와 다시 시도(처음 실패 뒤 자동으로 다시 부르지 않음), 첫 성공에서 폴링 시작, 5초·30초 예약, 첫 성공 뒤 폴링 실패는 안내 + 폴링 계속, 탭 숨김 멈춤·다시 보임 즉시 요청, 늦게 온 옛 응답 무시(abort), 동작 성공 뒤 즉시 다시 부르기, 연타 한 번만 요청, 삭제 취소면 요청 없음, 404 알림, 중지·시작의 네트워크 실패 → 알림 + 버튼 다시 켜짐(busy 해제), 401 → `/login`, 열기: 토큰 없음 → 탭을 열지 않음, null 탭 → 팝업 안내, opener 끊김, 정상 이동, 토큰 null·상태 아님·`url` 형식 오류(`UNKNOWN_ERROR`)·404·401(`/login`)·500에서 탭 닫힘과 SPEC 처리, 언마운트 뒤 요청 abort·탭 닫힘·타이머 없음 |
| `pages/WorkspaceListPage.test.tsx` | hook `vi.mock`. 화면 상태별 문구, 카드의 배지·사유·버튼 상태, 버튼 이름(`aria-label`), 알림 닫기 |
| `pages/ConsoleLayoutPage.test.tsx` | 이메일·로그아웃, 내 정보 실패 시 "다시 시도"(기존 `HomePage.test.tsx`의 내용을 옮긴다) |
| `App.test.tsx` | 로그인 상태로 `/`에 오면 머리글과 목록 화면. 지금의 "첫 화면" 테스트(이메일 확인)를 이 기준으로 바꾸고 이름도 고친다. `workspaceRepository`도 `vi.mock` |

### 문서
- `README.md` 콘솔 화면 표: `/` 행의 "내 이메일과 로그아웃"을 workspace 목록(상태, 열기·중지·시작·삭제, 상태 폴링)으로 바꾸고, 머리글(이메일·로그아웃)은 로그인 필요 화면 공통이라고 적는다.
- `console/CLAUDE.md` 고유 모듈: `workspaceRepository`, `lib/workspaceStatus.ts`(표시 상태·실패 사유 문구, 새 사유 코드를 더할 곳), `useWorkspaceList`(폴링·열기 순서), `ConsoleLayoutPage`(로그인 필요 화면의 레이아웃).
- `docs/design-notes.md`와 "한눈에 보기": 폴링 주기(apiserver 부하와 operator 관찰 주기로 정한 근거), 빈 탭을 먼저 여는 열기 순서와 쿼리 토큰의 대가.
- `docs/roadmap.md`: `ui-workspace-list` 체크, 현재 상태.

## 데이터 변경
- 없음. 브라우저 저장소에 새로 쓰는 값이 없다(토큰은 지역 변수로만).

## 외부 의존성
- 백엔드 API 5개(목록, 상세, 중지, 시작, 삭제)와 기존 `/users/me`. 바꾸지 않는다.
- 새 패키지 없음. Page Visibility API, `window.open`, `window.confirm`을 쓴다.

## 리스크 / 확인할 것
- **StrictMode의 effect 두 번 실행**: 개발 모드에서 첫 목록 요청이 두 번 가고 하나가 취소된다. 타이머가 둘 생기지 않는지 hook 테스트(cleanup)와 Network 탭으로 확인한다.
- **jsdom**: `window.open`은 구현이 없어 `vi.spyOn`으로 가짜 창을 돌려준다. `document.visibilityState`는 `Object.defineProperty`로 바꾸고 `visibilitychange`를 보낸다.
- **빈 탭의 `opener = null` 대입**: 같은 출처의 `about:blank`라 된다는 것을 브라우저 확인에서 본다(노트북 탭에서 `window.opener`가 null).
- **쿼리 토큰 방식**: SPEC "쿼리 토큰 방식의 확인"대로 실제 노트북(k3d)에서 열기와 주소창 토큰을 확인해 `implement.md`에 남긴다. 로컬 노트북 호스트(`*.sslip.io`)가 열리지 않는 환경이면 그 사실과 대신 확인한 방법을 남긴다.

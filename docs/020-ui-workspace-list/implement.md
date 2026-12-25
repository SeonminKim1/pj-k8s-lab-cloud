# IMPLEMENT: ui-workspace-list

## 진행 기록
- ▶ 1단계 T1 시작 — workspace 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/workspace.ts`, `errors/AppError.ts`(서버 code 1개, 콘솔 전용 3개), `errors/AppError.test.ts`. 확인 명령 통과(전체 204개). 리뷰: 고칠 것 없음. 버튼 상태 유니온을 `ActionAvailability` 타입으로 두었다(아래 "PLAN과 달라진 점").
- ▶ T2 시작 — workspace API 다섯 개와 응답 좁히기.
- ✔ T2 완료 — `data/workspaceRepository.ts`, `data/workspaceRepository.test.ts`. 확인 명령 통과. 리뷰 반영: 이름·토큰을 받는 네 함수를 객체 인자로 바꿈(둘 다 문자열이라 순서가 바뀌면 JWT가 경로에 실린다), 상세 `token`이 빈 문자열이면 `UNKNOWN_ERROR`.
- ▶ T3 시작 — 표시 상태·버튼·실패 사유·폴링 주기, 노트북 URL, 시각 표시, 목록 reducer.
- ✔ T3 완료 — `lib/workspaceStatus.ts`, `lib/notebookUrl.ts`, `lib/dateFormat.ts`, `lib/workspaceListReducer.ts`와 테스트. 확인 명령 통과(전체 316개). 리뷰: 고칠 것 없음. spec에 없던 결정 네 개를 spec에 적었다(아래 "spec과 달라진 점").
- ▶ T4 시작 — 목록 불러오기·폴링·탭 숨김·401·정리.
- ✔ T4 완료 — `hooks/usePageVisible.ts`, `hooks/useWorkspaceList.ts`(목록·폴링 부분), `hooks/useWorkspaceList.test.ts`. 확인 명령 통과(전체 334개). 리뷰: 고칠 것 없음. `renderHook`의 wrapper에 `<StrictMode>`를 넣으면 effect가 두 번 돌지 않아, StrictMode 테스트는 `reactStrictMode: true` 옵션을 쓴다(직접 확인).
- ▶ T5 시작 — 공통 머리글, 카드·배지·알림 컴포넌트, 레이아웃 page.
- ✔ T5 완료 — `components/AppHeader`·`WorkspaceCard`·`StatusBadge`·`NoticeBar`(+CSS Module), `pages/ConsoleLayoutPage`, 테스트 `ConsoleLayoutPage.test.tsx`·`NoticeBar.test.tsx`. 확인 명령 통과(전체 341개). 리뷰: 고칠 것 없음. 권고 반영: `NoticeBar`의 `role="status"` 영역은 항상 그리고 내용만 바꾼다(새로 붙인 live region은 화면 읽기 도구가 읽지 않는 일이 많다), 닫기 버튼은 영역 밖. 카드는 `aria-labelledby`로 h2를 가리킨다(이름 중복 읽기 방지).
- ▶ T6 시작 — 중지·시작·삭제·열기, 알림 닫기.
- ✔ T6 완료 — `hooks/useWorkspaceList.ts`(동작·열기·정리), 테스트 추가(전체 372개). 확인 명령 통과. 리뷰: 고칠 것 없음. 권고 반영: 동작 중 예상 못 한 예외도 `UNKNOWN_ERROR` 알림으로 보인다(삼키지 않음, 에러 내용은 싣지 않음), 열기 직후 세션이 사라진 경로 테스트 추가.
- ▶ T7 시작 — 목록 page(화면 상태별 그리기, 카드 연결).
- ✔ T7 완료 — `pages/WorkspaceListPage.tsx`·`.module.css`·`.test.tsx`, `lib/workspaceStatus.ts`에 `failureTextOf`. 확인 명령 통과(전체 392개). 리뷰: 고칠 것 없음. 권고 반영: "다시 시도"를 누르면 초점을 h1(`tabIndex=-1`)로 옮긴다, 목록 쪽 버튼 `aria-label`은 "목록 다시 시도"(머리글과 구분), "실패일 때만 사유" 판단을 lib(`failureTextOf`)로 옮겼다. 카드가 삭제돼 사라질 때 초점이 body로 가는 것은 받아들인다(T8 키보드 확인에서 본다).
- ▶ T8 시작 — 라우트 연결, `HomePage` 삭제, 실제 백엔드·operator·k3d에서 브라우저 확인.
- ✔ T8 완료 — `App.tsx`(`RequireAuth` → `ConsoleLayoutPage` → `/` `WorkspaceListPage`), `HomePage` 3개 파일 삭제, `App.test.tsx`(첫 화면을 목록 기준으로). 브라우저 확인은 아래 표. 리뷰 반영: 열기 검사가 토큰 없는 `/lab`도 통과시켜 첫 이동 요청을 잡아 다시 확인했고, 미뤄 둔 키보드 삭제 뒤 초점을 확인하다 초점 유실을 찾아 고쳤다(카드 제목·목록 제목으로 이동, 테스트 추가). 초점 수정 리뷰 반영: 목록 제목으로 옮기는 것은 초점이 마지막으로 들어 있던 카드가 사라질 때만, `preventScroll`로(폴링으로 다른 항목이 사라질 때 마우스 사용자의 스크롤을 건드리지 않게). 전체 397개 통과.
- ▶ T9 시작 — 문서 갱신.
- ✔ T9 완료 — `README.md` 화면 표(공통 머리글, `/`), `console/CLAUDE.md` 고유 모듈(`workspaceRepository`, `lib/workspaceStatus.ts`, `useWorkspaceList`, `ConsoleLayoutPage`, `NoticeBar`, `RequireAuth` 행 갱신), `docs/design-notes.md` 21절(폴링 주기, 열기 순서와 쿼리 토큰, 초점)과 "한눈에 보기" 3줄, 11.2 대가에 연결, `docs/roadmap.md`(체크, 현재 상태, 다음 `ui-workspace-create`). 리뷰 반영: spec "상태 갱신"의 주기 근거("operator가 60초 주기로 관찰")가 코드와 달라(`Pending` 동안은 `OPERATOR_RETRY_S` 2초마다) spec과 design-notes를 고쳤다. 주기는 그대로. 21절의 표현을 로그에 맞게 좁혔다.
- ✔ 코드 리뷰(`/code-review`) 반영 — 지적 5건 중 4건을 고쳤다. (1) 동작 성공 뒤 다시 불러온 목록이 올 때까지 처리 중 유지(연타 방지), (2) 상세를 기다리는 사이 유저가 빈 탭을 닫았으면 이동·알림 없음(`tab.closed`), (3) 카드에 있던 초점이 빈 곳으로 빠져나가면 기록을 지운다(나중에 카드가 사라져도 제목으로 튀지 않게), (4) 새 동작을 시작하면 이전 알림을 지운다(spec에 한 줄 추가). 나머지 1건(배지에 `undefined` 클래스)은 CSS가 묶음 선택자로 8개 상태를 모두 정의해 해당 없음. 테스트 7개 추가(전체 404개), 초점 브라우저 확인 다시 8/8(Chrome이 지우는 요소에 blur를 보내도 회귀 없음).

## 브라우저 확인 (2026-12-21)
헤드리스 Chromium(playwright-core, ui-login과 같은 방식)으로 `npm run dev`와 실제 백엔드·operator·k3d(로컬 PostgreSQL)를 확인했다. 스크립트 세 번(본 확인, 보충, 초점)과 API 직접 조회 한 번을 돌렸다. 스크립트와 로그는 저장소 밖(`/tmp/k8slab-browser/`)에 두었다.

| 확인 | 결과 |
|---|---|
| 로그인 뒤 `/` | 머리글(이메일·로그아웃), "내 workspace", 빈 목록 문구 |
| API로 생성 | 빈 목록의 30초 폴링에서 새 항목이 보임 |
| 준비 중 | 화면에서는 보지 못했다(본 확인의 실패 2개). API는 `pending`을 거친다(0.5초 간격 조회: 생성 약 9초, 시작 약 5.3초). 화면은 5초 폴링이라 그 구간이 폴링 사이에 끝나면 건너뛴다. SPEC 폴링 주기대로의 결과로 보고, "준비 중" 표시는 lib·page 테스트로 대신 확인한다 |
| 폴링 주기·타이머 하나 | 멈춘 상태에서 65초 동안 요청 2개, 간격 30초(StrictMode에서 타이머가 둘이면 요청이 더 많다) |
| 열기 | 새 탭의 첫 이동 요청이 `http://w….127.0.0.1.sslip.io:8080/lab?token=…`이고 200. 새 탭의 `window.opener`는 null, 제목 "JupyterLab" |
| 쿼리 토큰 방식 | 200 응답 뒤 새 요청 없이 주소가 `/lab`으로 바뀐다. JupyterLab 페이지가 주소에서 토큰을 지운다. 탭의 세션 기록은 1개(`history.length` 1). 브라우저 전체 방문 기록에 토큰 URL이 남는지는 헤드리스로 확인하지 못했다. PRD의 대가로 받아들인다 |
| 중지 | 실행 중 → 중지 중 → 중지됨. 중지됨에서 열기 꺼짐, 시작 켜짐 |
| 시작 | 중지됨 → 시작 중 → 실행 중(위 "준비 중" 행) |
| 탭 숨김 | 40초 동안 목록 요청 0개, 다시 보이면 바로 1개. 헤드리스라 `visibilityState`를 덮어쓰고 `visibilitychange`를 보내 흉내 냈다 |
| 키보드 | Tab으로 "lab5 중지"·"lab5 삭제"에 닿고 Enter로 동작. 초점은 아래 행 |
| 초점 | 처음 확인에서 동작을 시작하면 버튼이 꺼지며 초점이 body로 사라지는 것을 찾았다. 그래서 초점을 옮기도록 고쳤다(아래 "spec과 달라진 점"). 고친 뒤: Enter 직후·중지됨 뒤 초점이 카드 제목, 거기서 Tab 한 번이면 "lab5 시작", 삭제로 카드가 사라지면 목록 제목 |
| 백엔드 끄기 | Vite 프록시가 502 → 갱신 실패 안내 + 목록 유지. 다시 켜면 안내가 사라짐 |
| 삭제 | 취소면 그대로. 확인 문구 "lab1을(를) 삭제할까요? 노트북의 파일도 함께 지워져요." → 삭제 중 → 사라짐 → 빈 목록 |
| 401 | 저장된 토큰을 잘못된 값으로 바꾸면 다음 폴링에서 `/login`, "로그인이 만료됐어요. 다시 로그인해 주세요." |
| 360px·데스크톱 | 카드 두 장으로 확인. 360px에서 세로로 하나씩, 가로 스크롤 없음. 데스크톱은 한 줄에 나란히. 스크린숏으로 확인(보충 스크립트의 실패 2개는 같은 초에 만든 두 항목의 순서를 잘못 가정한 검사 오류) |
| 브라우저 콘솔 | 앱 에러·경고 없음. 일부러 낸 502·401의 리소스 로그만 남는다 |
| `npm run preview` | 빌드 결과에서 로그인 → 목록, 콘솔 이슈 0 |

## spec과 달라진 점
spec이 정하지 않은 경우를 구현하며 정해 `spec.md`에 더했다.
- 초점 이동(T8 브라우저 확인에서 발견, 사용자 결정): 동작을 시작하면 카드 제목으로, 초점이 있던 카드가 사라지면 목록 제목으로. `disabled` 규칙은 그대로 둔다(버린 대안: `aria-disabled`로 바꿔 초점 유지, 받아들이고 기록만).
- "알 수 없음"은 표시 상태 표의 1행보다 먼저 본다(`deleting` + 모르는 원하는 상태도 "알 수 없음", 폴링 30초).
- 원하는 상태를 모르면 중지·시작은 숨기고 열기·삭제는 끈다.
- 열기 결과 표의 행이 겹치면 상태 → `token` → `url` 순서. 둘 다 null이면 준비 중.
- `url`이 `/`로 끝나지 않으면 붙여서 연다.

## PLAN과 달라진 점
| 항목 | PLAN | 구현 |
|---|---|---|
| 단일 workspace 요청 인자 | `getWorkspace(name, token, signal)` 등 위치 인자 | `getWorkspace({ name, token, signal })`(`WorkspaceRequest`). 스택 규칙(인자 3개 이상은 객체). `listWorkspaces(token, signal)`는 그대로 |
| 상세 `token` 빈 문자열 | 다루지 않음 | `UNKNOWN_ERROR`(`login`의 빈 `access_token`과 같은 기준) |
| repository 테스트 방식 | 가짜 `fetch` | `requestJson`을 `vi.mock`(`authRepository.test.ts`와 같다). fetch·상태 코드는 `apiClient.test.ts`가 맡고, `readBody: false`를 호출 인자로 바로 확인한다 |
| reducer `loadFailed` | 처음 불러오기 실패 | 이미 `ready`면 갱신 실패로 처리(처음 실패 화면으로 돌아가지 않음을 reducer에서도 지킨다) |
| 탭 보임 구독 | `visibilitychange` 구독·해제 | `useSyncExternalStore`(구독·해제를 React가 맡는다) |
| 타이머가 부르는 refresh | `refresh`(useCallback) | `refreshRef`. 타이머 콜백이 `refresh`를 직접 참조하면 oxlint `react(immutability)` 경고 |
| `authFailureRef` 갱신 | 렌더마다 | `handleAuthFailure`가 바뀔 때 effect에서(렌더 중 ref 쓰기를 피한다). 다른 effect보다 먼저 선언 |
| 다시 보일 때 부르는 조건 | `ready`일 때 | `hasLoadedRef`(같은 뜻, 응답 콜백과 같은 기준) |
| 머리글 "다시 시도" | 버튼 이름 "다시 시도" | 보이는 글자는 "다시 시도", `aria-label`은 "내 정보 다시 시도"(목록 실패의 "다시 시도"와 한 화면에 함께 나올 수 있다) |
| `NoticeBar` | 알림이 있을 때 그린다 | 항상 그리고 `message: string \| null`. page는 조건부로 붙이지 않는다 |
| 컴포넌트 테스트 | `ConsoleLayoutPage.test.tsx`만 | `NoticeBar.test.tsx` 추가(영역 유지·닫기 버튼 위치) |
| 목록 제목 | 없음 | h1 "내 workspace"(`tabIndex=-1`, 다시 시도 뒤 초점 자리) |
| 실패 사유 판단 | page에서 `failureMessage` | `lib/workspaceStatus.ts`의 `failureTextOf(ws)`(표시 상태가 실패일 때만) |
| 처리 중 해제 시점 | 동작 성공 직후(`actionFinished` → 그 뒤 `refresh`) | 다시 불러온 목록을 반영한 뒤(`refresh`가 promise를 돌려주고 동작이 기다린다) |
| 동작 함수 반환 | `void` | `stop`·`start`·`remove`·`open`이 시작했는지 `boolean`. 카드가 true면 제목으로 초점을 옮긴다 |
| 버튼 상태 타입 | `availableActions`의 반환에 `'hidden' \| 'disabled' \| 'enabled'`를 직접 적음 | `types/workspace.ts`의 `ActionAvailability`. lib·component가 함께 쓴다 |

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙·에러 표현(`ErrorCode`) 준수
- [x] SPEC의 화면 상태·사용자 동작·에러 케이스를 브라우저에서 확인(T8). 예외: "준비 중" 배지는 폴링 사이에 지나가 화면에서 못 봤고 테스트로 대신 확인
- [x] `npm run typecheck`, `npm test`, `npm run build` 통과
- [x] `npm run preview`, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [x] README 화면 표, `console/CLAUDE.md` 고유 모듈, design-notes, roadmap 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 브라우저 확인 중 개발 DB(`k8s_lab`)에 테스트 유저 1명(`ui-list-…@example.com`)과 그 `Tenant` CR이 생겼다. workspace는 모두 지웠다. 개발 환경이라 그대로 두었다.
- **처리 중은 다시 불러온 목록이 올 때까지 이어진다**(코드 리뷰 반영, PLAN과 다름): T6에서는 성공 직후 풀어 옛 상태로 버튼이 잠깐 켜지는 대가를 받아들였으나, `console/CLAUDE.md` "처리 중에는 같은 대상의 버튼을 끈다"와 spec "연타로 요청이 두 번 가지 않는다"에 어긋나 고쳤다. `refresh`가 promise를 돌려주고 동작이 그것을 기다린다.
- **state를 유지한 채 effect만 다시 도는 재마운트는 지원하지 않는다**(Fast Refresh, 나중의 `<Activity>`): cleanup은 `busyRef`만 비우고 reducer의 `busy`는 두므로, 취소된 동작의 버튼이 꺼진 채 남을 수 있다. 지금은 개발 중에만 생긴다. `<Activity>`를 도입하면 cleanup에서 busy를 비우는 액션을 더한다.

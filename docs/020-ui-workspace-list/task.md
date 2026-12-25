# TASK: ui-workspace-list

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (병렬) T4, T5
4. (순차) T6
5. (순차) T7
6. (순차) T8
7. (순차) T9

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 흐름 hook은 목록·폴링(T4)과 동작·열기(T6)로 나눈다. 테스트가 많고(가짜 타이머, abort, 가짜 창) 하루를 넘기 쉽다.
- `HomePage` 삭제는 `App.tsx`가 import를 바꾸는 T8에서 한다(작업마다 빌드가 통과해야 한다).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [x] T1 [ui-workspace-list] types·에러 항목: `types/workspace.ts`(PLAN types 행), `errors/AppError.ts`에 `WORKSPACE_NOT_FOUND`(서버, `SERVER_ERRORS`에도), `WORKSPACE_REFRESH_FAILED`·`POPUP_BLOCKED`·`WORKSPACE_ACCESS_NOT_READY`(콘솔 전용). 테스트 `errors/AppError.test.ts`(서버 code 매핑, 콘솔 전용 code는 `UNKNOWN_ERROR`) — 선행: 없음
- [x] T2 [ui-workspace-list] data 접근: `workspaceRepository.ts`(목록·상세·중지·시작·삭제, 응답 좁히기, 이름 인코딩, 중지·시작·삭제는 `readBody: false`). 테스트 `data/workspaceRepository.test.ts`(가짜 `fetch`: 필드 누락·타입 다름 → `UNKNOWN_ERROR`, 모르는 status·desired → `'unknown'`, `created_at` 파싱 실패, 상세 `token`, 이름 인코딩, 메서드·경로) — 선행: T1
- [x] T3 [ui-workspace-list] lib 순수 로직: `workspaceStatus.ts`(`toDisplayStatus`, `isTransitioning`, `availableActions(ws, busy)`, `failureMessage`, `nextPollDelayMs`), `notebookUrl.ts`, `dateFormat.ts`, `workspaceListReducer.ts`. 테스트는 PLAN "테스트" 표의 lib 행 네 개(10조합 + `unknown`, 버튼 표의 행마다, 실패 사유 7행, 폴링 주기, URL 검사, 0 채움, reducer 전이) — 선행: T1
- [x] T4 [ui-workspace-list] 흐름 hook 1 — 목록·폴링: `usePageVisible.ts`, `useWorkspaceList.ts`의 처음 불러오기·다시 시도·폴링(ref로 읽는 예약, 새 요청이 옛 요청 abort, 탭 숨김 멈춤·다시 보임 즉시 요청)·401·언마운트 정리·StrictMode 재초기화. 테스트 `hooks/useWorkspaceList.test.ts`의 해당 행(처음 실패 뒤 자동 재시도 없음, 첫 성공에서 폴링 시작, 5초·30초, 첫 성공 뒤 실패는 안내 + 계속, 늦은 응답 무시, 탭 숨김, 401, 언마운트 뒤 요청 abort·타이머 없음) — 선행: T2, T3
- [x] T5 [ui-workspace-list] components와 레이아웃 page: `components/`(`AppHeader`, `WorkspaceCard`, `StatusBadge`, `NoticeBar`와 CSS Module), `pages/ConsoleLayoutPage.tsx`(`useCurrentUser` → `AppHeader` + `<Outlet />`). 테스트 `pages/ConsoleLayoutPage.test.tsx`(`useCurrentUser`를 `vi.mock`, 기존 `HomePage.test.tsx` 방식: 이메일, 로그아웃, 실패 시 "다시 시도") — 선행: T3
- [x] T6 [ui-workspace-list] 흐름 hook 2 — 동작·열기: `useWorkspaceList.ts`에 `stop`·`start`·`remove`·`open`·`dismissNotice`(busy와 ref로 연타 막기, 삭제 확인, 성공 뒤 즉시 다시 부르기, 열기 순서: 세션 확인 → 빈 탭 → `opener = null` → 상세 → 이동 또는 닫기, 언마운트 때 동작 abort·빈 탭 닫기). 테스트 `hooks/useWorkspaceList.test.ts`의 나머지 행(연타 한 번, 삭제 취소, 404 알림, 네트워크 실패 뒤 busy 해제, 열기의 토큰 없음·null 탭·정상·토큰 null·상태 아님·`url` 형식 오류·404·401·500, 언마운트 뒤 탭 닫힘) — 선행: T4
- [x] T7 [ui-workspace-list] 목록 page: `pages/WorkspaceListPage.tsx`, `.module.css`(화면 상태별 그리기, `availableActions(ws, busy)` 결과를 카드에, `onOpen`은 await 없이 `() => open(name)`). 테스트 `pages/WorkspaceListPage.test.tsx`(`useWorkspaceList`를 `vi.mock`: 화면 상태별 문구, 배지·사유·버튼 상태, `aria-label`, 알림 닫기) — 선행: T5, T6
- [x] T8 [ui-workspace-list] 라우트 연결과 브라우저 확인: `App.tsx`(`RequireAuth` → `ConsoleLayoutPage` → `/` `WorkspaceListPage`), `HomePage` 3개 파일 삭제, `App.test.tsx`("첫 화면" 테스트를 목록 기준으로 바꾸고 이름도 고침, `workspaceRepository` `vi.mock`). 브라우저 확인(`npm run dev` + 백엔드·operator·k3d): 빈 목록, API(`/docs`)로 만든 뒤 준비 중 → 실행 중, 열기(새 탭, `window.opener` null, 쿼리 토큰 방식과 주소창 토큰), 중지 중 → 중지됨, 시작 중 → 준비 중 → 실행 중, 삭제 확인·취소, 삭제 중 → 사라짐, 백엔드를 끈 뒤 갱신 실패 안내와 회복, 탭 숨김 때 Network 탭에 요청 없음, 401 → 로그인 화면, 360px·키보드만으로 조작, 콘솔 에러 없음, `npm run preview`. 노트북 호스트(`*.sslip.io`)가 열리지 않으면 열기는 새 탭의 이동 URL과 `curl -H 'Host: …' 127.0.0.1:8080`으로 노트북 응답을 대신 확인하고 그 사실을 남긴다. 결과는 `implement.md` — 선행: T7
- [x] T9 [ui-workspace-list] 문서: `README.md` 콘솔 화면 표(`/` 행, 공통 머리글), `console/CLAUDE.md` 고유 모듈(`workspaceRepository`, `lib/workspaceStatus.ts`, `useWorkspaceList`, `ConsoleLayoutPage`), `docs/design-notes.md`와 "한눈에 보기"(폴링 주기 근거, 빈 탭을 먼저 여는 열기 순서와 쿼리 토큰의 대가), `docs/roadmap.md`(`ui-workspace-list` 체크, 현재 상태), `implement.md` 완료 체크리스트 — 선행: T8

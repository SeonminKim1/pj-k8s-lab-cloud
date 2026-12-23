# TASK: ui-console-layout

## 실행 흐름
1. (병렬) T1, T2
2. (병렬) T3, T5
3. (병렬) T4, T6
4. (순차) T7
5. (순차) T8
6. (순차) T9

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- `data`·`errors`는 바뀌지 않는다(PLAN). 그래서 스택 기본 순서의 data·`ErrorCode` 작업이 없다.
- T3이 끝나도 화면은 지금 모양 그대로 동작해야 한다. 레이아웃이 Context를 제공하는 것만 먼저 넣고, 새 모양은 T6·T7에서 바꾼다.
- T3~T6 동안 레이아웃 page가 `useCurrentUser`와 `useWorkspacePolling` 두 hook을 부른다("page는 hook 하나" 규칙). T7에서 `useConsoleLayout` 하나로 바뀌므로 그 사이만 받아들인다.

## 작업
- [ ] T1 [ui-console-layout] types·lib + 테스트: `types/workspace.ts`의 `WorkspaceSummary`, `types/usage.ts`의 `MonthlyTotal`(`{ month, amount }`. T4 hook과 T5 컴포넌트가 함께 쓴다), `lib/workspaceSummary.ts`의 `summarizeWorkspaces`(PLAN의 시험 7가지), `lib/usageFormat.ts`의 `formatMonthUsageLabel` — 선행: 없음
- [ ] T2 [ui-console-layout] 폴링 hook + 테스트: `lib/workspacePollingReducer.ts`(폴링 상태와 동작을 옮김) + 테스트, `hooks/useWorkspacePolling.ts`(지금 hook의 폴링 부분, `refreshNow`는 처음 불러오기 성공 전에 아무것도 하지 않음) + `useWorkspacePolling.test.ts`. 옮기기 전 `useWorkspaceList.test.ts`의 시험 이름 목록을 저장해 둔다. 이 작업에서는 기존 hook을 아직 고치지 않는다(새 hook을 옆에 만든다) — 선행: 없음
- [ ] T3 [ui-console-layout] 동작 hook 전환 + 테스트: `hooks/useWorkspacePollingContext.ts`, `useWorkspaceList.ts`(폴링 부분을 빼고 Context에서 읽음, `refreshNow`를 기다리는 세 곳, 의존성은 `refreshNow`만, 반환 모양 유지), `workspaceListReducer.ts`(`busy`·`notice`만) + 테스트, `ConsoleLayoutPage.tsx`에 Context 제공자만 추가. `useWorkspaceList.test.ts`는 감싸개(폴링 제공자 안에서 목록 쪽 자식만 켜고 끔)로 옮기고 폴링 시험은 지운다(T2로 옮겨졌는지 시험 이름 목록으로 비교). 새 시험: 목록 쪽 언마운트 뒤 폴링 계속. `ConsoleLayoutPage.test.tsx`에 목록 mock 추가, `App.test.tsx`의 사용량 경로 시험에 목록 응답이 설정돼 있는지 확인 — 선행: T2
- [ ] T4 [ui-console-layout] 레이아웃 hook + 테스트: `useWorkspaceSizes`(실패 상태에서만 `pathname`이 바뀌면 다시), `useMonthlyTotal`(경로 이동마다, 쿼리만 바뀌면 안 부름, 직전 값 유지, 취소), `useSidebarDisclosure`(토글, Esc 닫기와 초점, 경로 이동·768px 이상이면 닫힘), `useConsoleLayout`(위와 `useCurrentUser`·`useWorkspacePolling`을 묶고 요약 계산), `test/setup.ts`의 `matchMedia` 대체. 401은 각 hook에서 `useAuthFailure` — 선행: T1, T2
- [ ] T5 [ui-console-layout] 컴포넌트 + 테스트: `PageHeader`(브레드크럼 `nav aria-label="위치"`, 마지막 항목 `aria-current`, `h1` ref·`titleId`, 동작 자리), `AppTopBar`(메뉴 버튼 `aria-expanded`·`aria-controls`, 제품 이름, `MonthlyTotal | null`), `AppSidebar`(메뉴 `NavLink`·개수, 요약 패널 SPEC 표 다섯 행, "실행 현황" 초점 대상, 계정). 각 `.module.css`(디자인 값만, 768px 미디어 쿼리). 아이콘 `aria-hidden` — 선행: T1
- [ ] T6 [ui-console-layout] 페이지 머리 적용 + 테스트: `WorkspaceListPage`(`PageHeader` "Workspace", 동작 "만들기", `section`의 `aria-labelledby`를 `titleId`로), `UsagePage`(`PageHeader` "사용량", 동작 `UsageMonthNav`, 다시 시도 뒤 초점을 `h1`으로), `UsageMonthNav`(`h1`·`titleRef` 제거). 테스트: `WorkspaceListPage.test.tsx`(제목, 갱신 실패 상태로 들어올 때 안내), `UsagePage.test.tsx`(제목, 초점), `UsageMonthNav.test.tsx`(`titleRef` 시험 정리), `App.test.tsx`(제목) — 선행: T5
- [ ] T7 [ui-console-layout] 레이아웃 조립 + 테스트: `ConsoleLayoutPage.tsx`(`useConsoleLayout` 하나, 건너뛰기 링크, `AppTopBar`, `AppSidebar`, `<main tabIndex=-1>`, Context 제공자), `ConsoleLayoutPage.module.css`(격자, 768px 경계), `AppHeader.tsx`·`.module.css` 삭제. `ConsoleLayoutPage.test.tsx` 다시 씀(PLAN 목록) — 선행: T3, T4, T6
- [ ] T8 [ui-console-layout] 브라우저 확인(`npm run dev` + 로컬 백엔드·operator·k3d): 메뉴 이동과 지금 화면 표시, 시작·중지 때 사이드바와 목록이 함께 바뀜, Network에서 목록 요청이 하나뿐이고 사용량 화면에서도 30초 폴링, 화면 이동마다 사용량 요청 하나, 상단바 금액이 사용량 화면 합계와 같음, 크기 목록·사용량 요청을 DevTools로 막았을 때 본문 동작, 360px 펼침·Esc·경로 이동 닫힘, 키보드만으로 건너뛰기 링크·메뉴·로그아웃, 콘솔 에러·경고 없음, `npm run preview`. 스크린샷을 `implement.md`에 남긴다 — 선행: T7
- [ ] T9 [ui-console-layout] 문서: `console/CLAUDE.md` 고유 모듈(PLAN "문서"), 020·023 spec의 머리글 절을 이 기능을 가리키는 한 줄로, `docs/design-notes.md`(문제 → 선택지 → 결정 → 대가 → 검증, "한눈에 보기" 한 줄), `docs/roadmap.md` 체크·현재 상태, `docs/getting-started.md` 화면 표 확인, `implement.md` 완료 체크리스트 — 선행: T8

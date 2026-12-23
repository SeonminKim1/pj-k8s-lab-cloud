# IMPLEMENT: ui-console-layout

## 진행 기록
- ▶ 1단계 (병렬, 하나씩) T1 시작 — 요약 계산과 월 금액 표시의 타입·순수 함수
- ✔ T1 완료 — `types/workspace.ts` `WorkspaceSummary`, `types/usage.ts` `MonthlyTotal`, `lib/workspaceSummary.ts`(`summarizeWorkspaces`, `pricesBySize`) + 테스트 9개, `lib/usageFormat.ts` `formatMonthUsageLabel` + 테스트. 확인 명령 통과(테스트 747개). 리뷰 반영: 크기 목록 → 단가 `Map` 변환을 hook이 아니라 lib의 `pricesBySize`로 두고 테스트했다
- ▶ T2 시작 — 폴링만 맡는 `useWorkspacePolling`을 기존 hook 옆에 새로 만든다(기존 hook은 T3에서 고친다)
- ✔ T2 완료 — `lib/workspacePollingReducer.ts`(폴링 상태 4필드와 동작 4개) + 테스트 8개, `hooks/useWorkspacePolling.ts`(`state`·`retry`·`reload`·`refreshNow`) + 테스트 25개(원본 폴링 시험 20개를 이름 그대로 옮김, 새 `refreshNow` 시험 5개). 옮기기 전 `useWorkspaceList.test.ts`의 describe·it 이름 58줄을 `/tmp/wl-tests-before.txt`에 저장했다(T3에서 비교). 확인 명령 통과(테스트 780개). 리뷰 반영: reducer `loaded`에 `...state`를 남겼다(필드를 더해도 사라지지 않게), 기다리는 중 `reload`가 오면 옛 promise가 끝나는 시험을 더했다
- ▶ 2단계 (병렬, 하나씩) T3 시작 — `useWorkspaceList`를 Context의 폴링에 연결하고 동작·알림만 남긴다
- ✔ T3 완료 — 새 `hooks/useWorkspacePollingContext.ts`(제공자 밖이면 예외). `useWorkspaceList.ts`는 폴링을 빼고 Context를 읽는다(`refreshNow`를 기다리는 곳 셋, 의존성은 안정된 `refreshNow`·`retry`·`reload`만, `state`는 폴링 상태와 동작 상태를 `useMemo`로 합침). `workspaceListReducer.ts`는 `busy`·`notice`만 남기고 `WorkspaceListState`를 두 상태의 합으로 바꿨다. `ConsoleLayoutPage.tsx`가 Context를 제공한다(T7 전까지 hook 둘). 테스트: 동작 시험은 `Host`(실제 폴링 제공) 안의 `ListProbe`만 켜고 끄는 감싸개로 옮겼고, 원본 이름 58줄이 두 파일에 모두 있는 것을 스크립트로 비교했다. 새 시험 4개(상태 합치기, retry·reload 전달, 목록 화면을 내려도 폴링 계속, 제공자 밖 예외). "동작 중 언마운트" 시험은 목록 쪽만 내리고 폴링이 이어지는 것까지 본다. reducer 시험 두 개('목록이 바뀌어도 처리 중은 유지된다', '목록 갱신은 알림을 지우지 않는다')는 reducer가 목록 동작을 받지 않아 일어날 수 없게 되어 지웠다. `ConsoleLayoutPage.test.tsx`에 폴링 mock 추가. 확인 명령 통과(테스트 755개). 리뷰: 고칠 것 없음. reducer 이름 `workspaceListReducer`는 목록 화면 hook(`useWorkspaceList`)의 상태라는 뜻으로 그대로 둔다
- ▶ T5 시작 — 표시 전용 컴포넌트 `PageHeader`, `AppTopBar`, `AppSidebar`(아직 화면에 연결하지 않는다)
- ✔ T5 완료 — `PageHeader`(브레드크럼 `ol`, 마지막 항목 `aria-current`, `h1` id·ref·`tabIndex=-1`, 동작 자리), `AppTopBar`(메뉴 버튼 `aria-expanded`·`aria-controls`, 768px 이상에서 숨김, 제품 이름만 말줄임, "12월 사용 1,234.50원"), `AppSidebar`(메뉴 `NavLink`, 개수는 `aria-hidden`, 요약 패널 다섯 행, "실행 현황" `h2` 초점 대상, 계정, `data-open`으로 768px 미만 접힘). 아이콘은 인라인 SVG 둘(`aria-hidden`). 테스트 23개. 확인 명령 통과(테스트 778개). 리뷰 반영: 브레드크럼 구분자를 `content: '/' / ''`로 바꿔 화면 읽기가 읽지 않게 했다, 시험 넷 추가(아이콘 `aria-hidden`, 실패 때 메뉴 개수 비움, `data-open`, 동작 없을 때 자리 없음), SPEC에 두 줄 추가(아래)
- ▶ 3단계 (병렬, 하나씩) T4 시작 — 레이아웃 hook(크기 단가, 이번 달 금액, 좁은 화면 펼침)과 `useConsoleLayout`
- ✔ T4 완료 — `useWorkspaceSizes`(실패 상태에서만 `pathname`이 바뀌면 다시), `useMonthlyTotal`(경로 이동마다, 쿼리만 바뀌면 안 부름, 직전 값 유지), `useSidebarDisclosure`(`location.key`가 바뀌면 렌더 중에 닫힘, 넓어지면 닫힘, Esc는 `onKeyDown`으로만), `useConsoleLayout`(다섯 hook을 묶고 요약을 `useMemo`로 계산, 요약 다시 시도는 초점을 제목으로). 테스트 도우미 `test/matchMedia.ts`(폭 하나를 흉내, 바뀔 때만 알림)·`test/navigationHarness.ts`(hook을 내리지 않고 경로만 옮김), `setup.ts`에 matchMedia 대체. 테스트 25개. 확인 명령 통과(테스트 803개). 리뷰 반영: 처음에는 "펼친 경로"로 펼침을 판단해 열었던 경로로 돌아오면(뒤로 가기, 브레드크럼) 다시 펼쳐졌다. 이동마다 바뀌는 `location.key`로 바꾸고 돌아오기·같은 경로 이동 시험을 더했다. matchMedia 대체는 값이 같으면 알리지 않게 했다
- ▶ T6 시작 — 목록·사용량 화면 머리를 `PageHeader`로
- ✔ T6 완료 — `WorkspaceListPage`(브레드크럼·제목 "Workspace", 동작 "만들기", `section` `aria-labelledby`는 그대로 `workspace-list-title`), `UsagePage`(`section` + `PageHeader` "사용량", 동작 자리에 `UsageMonthNav`, 다시 시도 뒤 초점은 `h1`), `UsageMonthNav`(`h1`·`titleRef` 제거, 달 제목은 글자, 모르면 그리지 않음), 두 화면 CSS의 옛 제목 스타일 삭제. 테스트: 제목 이름 수정(App·목록·사용량), 빈 목록 시험은 브레드크럼 목록을 빼고 셈, 페이지 머리 시험 추가, `UsageMonthNav`의 `titleRef` 시험 삭제(`PageHeader` ref 시험이 대신). 갱신 실패로 들어올 때 안내는 기존 시험('갱신 실패: 마지막 목록과 안내를 함께 보인다')이 첫 렌더로 확인한다(주석 추가). 가짜 API(Playwright route)로 1280px 목록·사용량, 360px 사용량을 찍었다(`/tmp/shots/025/t6-*.png`, 머리글은 T7 전이라 옛 모양). 확인 명령 통과(테스트 803개). 리뷰 반영: 023 spec의 달 제목 문장 넷과 025 spec을 고쳤다, 빈 달 글자 요소를 그리지 않는다
- ▶ T7 시작 — 레이아웃 조립
- ✔ T7 완료 — `ConsoleLayoutPage`가 `useConsoleLayout` 하나를 부르고, 건너뛰기 링크(`#console-main`) → `AppTopBar` → `AppSidebar` + `<main id="console-main" tabIndex=-1>`을 `WorkspacePollingContext`로 감싼다(사이드바 id와 `aria-controls`는 같은 상수). `components/AppHeader.*` 삭제(`src`에 참조 없음). 768px 미만은 위아래로 쌓고, 이상은 옆으로 둔다. 넓은 화면에서 상단바(높이 56px)와 사이드바(폭 216px, 상단바 아래 높이)는 sticky로 고정한다. 테스트: `ConsoleLayoutPage.test.tsx`를 실제 hook + data mock으로 다시 썼다(구성, 건너뛰기, 금액·사용량 실패, 메뉴, 요약 행, 다시 시도 초점, 계정·401, 좁은 화면 토글·Esc·이동 시 닫힘·넓어지면 닫힘). `App.test.tsx`는 크기·사용량 요청을 끝나지 않는 promise로 기본 설정. 1280px 목록·사용량·스크롤, 360px 닫힘·펼침, 건너뛰기 링크를 찍었다(`/tmp/shots/025/t7-*.png`). 확인 명령 통과(테스트 813개, 첫 조각 308.77kB, gzip 98.17kB). 리뷰 반영: 사이드바가 본문 높이로 늘어나 요약·계정이 화면 밖으로 밀리던 것을 sticky로 고쳤고, 폭을 page CSS의 `nav` 선택자에서 `AppSidebar.module.css`로 옮겼다. 건너뛰기 링크의 초점 이동은 jsdom이 못 해서 T8에서 본다
- ▶ T8 시작 — 브라우저 확인(로컬 k3d `k8s-lab` + API + operator, `OPERATOR_BILLING_INTERVAL_S=30`)
- ✔ T8 완료 — Playwright로 새 유저를 가입시켜 실제 백엔드에 붙여 확인했다(dev `:5173`, preview `:4173`)
  - 만들기 → 실행 중: 사이드바 "실행 중 1개 · 시간당 100원"과 카드 "실행 중"이 함께 보인다. 중지하면 5.4초 뒤 둘 다 "과금 중인 workspace 없음"·"중지됨"으로 바뀐다
  - 목록 요청: 준비 중 12초에 2개(5초 주기 한 줄기), 사용량 화면 35초에 1개(30초 주기). 화면 이동 때 목록·크기 요청은 없다. 돌아오면 마지막 목록이 바로 보인다
  - 사용량 요청: preview에서 사용량 화면으로 이동할 때 2개(레이아웃 1, 화면 1), 목록으로 돌아올 때 1개. 달 이동(쿼리만)은 화면 요청 1개뿐이다. dev에서 3개는 StrictMode의 effect 두 번 실행 때문이다
  - 상단바 "12월 사용 0.04원" = 사용량 화면 월 합계 0.04원(집계 뒤 다시 이동해 비교)
  - 요청 막기: 크기 목록을 막으면 "실행 중 1개"(요금 숨김), 본문은 그대로다. 사용량을 막으면 상단바 금액이 비고, 사용량 화면은 자기 에러와 "다시 시도"를 보인다. 사이드바는 그대로다
  - 키보드: 첫 Tab이 "본문으로 건너뛰기", Enter로 초점이 `console-main`. 360px에서 메뉴 버튼 Enter로 펼침(`aria-expanded=true`), Esc로 닫히고 초점은 메뉴 버튼, 메뉴로 이동하면 닫힘, 로그아웃 Enter로 `/login`
  - 콘솔 에러·경고: preview에서 없음. dev의 `ERR_FAILED`는 일부러 막은 요청뿐이다
  - 스크린샷: `/tmp/shots/025/t8-*.png`(준비 중, 실행 중, 사용량, 크기·사용량 막음, 360px 펼침·이동 뒤, preview 사용량)
- ▶ T9 시작 — 문서
- ✔ T9 완료 — `console/CLAUDE.md` 고유 모듈(`AppHeader` 행 삭제, `ConsoleLayoutPage`·`useWorkspaceList` 수정, 폴링·사이드바/상단바·`PageHeader` 행 추가), 020 "공통 머리글"·023 "공통 머리글 수정"을 025를 가리키는 한 줄로(의존 리소스·넘기는 규칙의 머리글 언급도 함께), `design-notes.md` 27.1과 "한눈에 보기", `roadmap.md` 체크·현재 상태·다음, `getting-started.md` 화면 표의 머리글 행을 레이아웃 설명으로
- ✔ 코드 리뷰(`/code-review`, 6건 모두 사소) 반영 4건
  - 건너뛰기 링크: 해시 이동이 방문 기록을 늘리고 location을 바꿔 좁은 화면 사이드바를 닫았다. `onClick`에서 기본 동작을 막고 `main`에 초점만 옮긴다. 테스트 추가(기본 동작을 막지 않으면 실패함을 확인), 실제 브라우저에서 주소·기록 그대로, 펼친 사이드바 유지를 봤다
  - `useWorkspacePolling`의 handle을 `useMemo`로 묶었다(Context 값이라 사이드바 펼침·금액 응답마다 목록 화면이 다시 그리던 것). 같은 handle을 돌려주는 테스트 추가
  - 랜드마크: 사이드바를 `<aside aria-label="사이드바">`로, 메뉴만 그 안의 `<nav aria-label="메뉴">`로(요약·계정이 메뉴 랜드마크에 섞이던 것). spec 접근성 절 수정
  - `console/CLAUDE.md`: `setup.ts` 행에 `matchMedia` 대체, `navigationHarness.ts` 행 추가
  - 반영하지 않음: 상단바 금액이 사용량 "새로 고침"을 따라가지 않는 것(spec "상단바 이번 달 금액"이 폴링하지 않고 잠시 다를 수 있음을 정했다), 펼친 사이드바가 본문의 Esc로 닫히지 않는 것(spec이 대화상자 Esc와 겹치지 않게 사이드바·메뉴 버튼 안에서만 받기로 정했다. 펼침은 본문을 미는 공개 영역이라 초점을 옮기지 않는다)
  - 확인 명령 통과(테스트 815개, 첫 조각 308.98kB)

## spec과 달라진 점
- T4: "좁은 화면"의 닫힘 조건을 "경로가 바뀌면"에서 "이동이 일어나면(같은 메뉴 다시 누름, 뒤로 가기, 쿼리만 바뀜 포함)"으로 넓혔다. 열었던 경로로 돌아왔을 때 다시 펼쳐지지 않게 하려는 것이다
- T6: 달을 모르면 달 글자를 그리지 않는다(023은 "사용량"). 025 "화면별 브레드크럼과 페이지 머리"와 023 해당 문장을 고쳤다
- T5: "구성"의 사이드바 메뉴에 "메뉴의 개수는 화면 읽기에서 숨긴다"를, "사이드바 요약 패널"에 "다시 시도"의 `aria-label` "실행 현황 다시 시도"를 더했다(구현하며 정한 것, spec.md에 반영)
- T7: spec에 없던 스크롤 동작을 정했다. 넓은 화면에서 상단바와 사이드바를 고정한다(본문이 길어도 요약 패널·계정이 화면 안에 남게)

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙(page는 hook 하나, components는 표시만) 준수, 새 `ErrorCode` 없음
- [x] SPEC의 화면 상태·사용자 동작·에러 케이스를 브라우저에서 확인(T8)
- [x] `npm run typecheck`, `npm test`, `npm run build` 통과
- [x] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [x] 문서 갱신(`console/CLAUDE.md`, 020·023 spec, `docs/design-notes.md`, `docs/roadmap.md`, `docs/getting-started.md` 화면 표 확인)
- [x] task.md 체크리스트 모두 완료

## 메모
- 없음

# IMPLEMENT: ui-workspace-table

## 진행 기록
- ▶ 1단계 (병렬, 하나씩) T1 시작 — 요금 칸·필터·동작 배치·토스트 목록·토스트 문구의 타입과 순수 함수
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceStatusFilter`, `PriceCell`, `RowActions`), `types/toast.ts`, `lib/workspaceTable.ts`(`priceCellOf`, `parseStatusFilter`, `normalizeQuery`, `matchesFilter`, `filterWorkspaces`, `isDefaultFilter`, `rowActions`), `lib/toastQueue.ts`, `lib/workspaceToast.ts` + 테스트 3파일. 확인 명령 통과(테스트 880개). 리뷰 반영: 넘칠 때 방금 붙인 토스트는 빼지 않게(실패 3개 + 성공 1개에서 성공이 바로 사라지던 경우), pending + 중지 요청이 중지 필터에 드는 시험 추가
- ▶ T4 시작 — `⋯` 메뉴(menu button 패턴, 화면 기준 위치)와 표 공통 CSS
- ✔ T4 완료 — `components/ActionMenu.tsx`·`.module.css` + 테스트 14개, `components/Table.module.css`, `Button`에 `iconSm` 크기. 확인 명령 통과(테스트 894개). 리뷰 반영: 표 칸의 `max-width`는 브라우저가 무시해 이름 열 폭을 칸의 `min-width`와 안쪽 감싸개(`.stickyContent`)의 `max-width`로 정함, 메뉴 버튼 크기는 `className`으로 덮지 않고 `Button`에 `iconSm`을 더함(고유 모듈 규칙), 아래 자리가 모자랄 때 위로 띄우는 시험 추가. `buttonRef`는 콜백 ref만 받는다(lint immutability 규칙)

- ▶ T6 시작 — 만들기 성공 토스트에 쓸 이름을 대화상자에서 목록 화면으로 넘긴다
- ✔ T6 완료 — `useWorkspaceCreate`·`WorkspaceCreatePage`의 `onCreated(name)`(서버에 보낸, 앞뒤 공백을 지운 값) + 시험 1개, `WorkspaceListPage.test.tsx` 한 줄. 확인 명령 통과(테스트 895개). 리뷰: 고칠 것 없음. 이름이 토스트까지 가는 단언은 T9에서 목록 화면 테스트에 넣는다

- ▶ 2단계 (병렬, 하나씩) T2 시작 — 레이아웃이 가질 토스트 목록과 사라짐 타이머, Context
- ✔ T2 완료 — `hooks/useToasts.ts`(마감 시각을 ref에 두고 남은 시간으로 다시 걸기, 마우스·초점 멈춤을 따로 세기, 탭 숨김, 경로 변경에 모두 지우기), `hooks/useToastContext.ts` + 테스트 15개. 확인 명령 통과(테스트 910개). 리뷰 반영: 경로 지우기를 effect에서 렌더 중으로 옮김(자식 effect가 먼저 돌아 새 화면이 마운트 때 띄운 토스트까지 지워지고 옛 토스트가 한 번 그려지던 문제), Context용 `api`를 늘 같은 객체로 따로 돌려줌, 닫을 때 멈춤 기록도 뺌, plan의 반환값 이름(`pause`·`resume` → `setHold`)을 고침. 받아들임: 마우스를 올리고 내릴 때 레이아웃이 다시 그려진다(`held`가 state)

- ▶ T3 시작 — 공통 모달(삭제 모달이 쓴다)과 토스트 영역
- ✔ T3 완료 — `components/Modal.tsx`·`.module.css`(022 대화상자와 같은 방식, 열 때 초점 ref, 닫기는 `iconSm`) + 테스트 6개, `components/ToastRegion.tsx`·`.module.css`(숨긴 `role="status"`에 새 토스트 문구만, 보이는 목록은 live region 아님, 종류를 "알림"·"실패" 글자로, 마우스·초점 멈춤 콜백, `prefers-reduced-motion`) + 테스트 10개, `ToastHoldReason`을 `types/toast.ts`로 옮김(components가 hooks를 import하지 않게). 확인 명령 통과(테스트 926개). 리뷰 반영: 가장 새 토스트가 닫혀 목록이 줄 때 남은 토스트를 다시 읽던 문제(알린 id보다 큰 id가 올 때만 바꿈), 토스트가 없으면 "알림" 목록 영역을 그리지 않음. 받아들임: 마우스를 올린 채 같은 key로 바뀐 토스트는 마우스를 움직이기 전까지 멈추지 않는다(새 id라 멈춤 기록이 없다)

- ▶ 3단계 (병렬, 하나씩) T5 시작 — 레이아웃이 단가·토스트 Context를 주고 토스트 영역을 그린다
- ✔ T5 완료 — `hooks/useWorkspacePricesContext.ts`(제공자 밖은 `undefined`로 구분), `useConsoleLayout.ts`(`prices`·`toasts`, `dismissToast`·`runToastAction`: 화면 제목에 초점 → 닫기 → `run`, 화면을 옮기는 동작은 초점을 옮기지 않음), `ConsoleLayoutPage.tsx`(Context 제공, `ToastRegion`) + 테스트 9개. 확인 명령 통과(테스트 935개). 리뷰 반영: 본문에 초점 가능한 `h1`이 없으면 `main`으로 물러남, "사용량 보기" 뒤 초점은 메뉴 이동과 같이 옮기지 않는다고 spec에 적음, `console/CLAUDE.md` `ConsoleLayoutPage` 행을 T11 문서 목록에 더함

- ▶ T8 시작 — 검색·필터 조건을 URL과 주고받는 hook, 필터 바, 표, 삭제 모달
- ✔ T8 완료 — `hooks/useWorkspaceFilter.ts`(URL이 원본, `replace`, 기본값·틀린 `status`는 쿼리에서 뺌) + 테스트 8개, `components/WorkspaceFilterBar.tsx`(선택지 값·순서는 lib `STATUS_FILTER_VALUES`) + 테스트 6개, `components/WorkspaceTable.tsx`(행을 `memo` 컴포넌트로, 이름 칸·`⋯` 버튼을 이름별 콜백 ref로 알림) + 테스트 15개, `components/WorkspaceDeleteDialog.tsx`(정확히 같은 이름 + 삭제 가능일 때만 켜짐, Enter 제출) + 테스트 6개, `test/navigationHarness.ts`의 `go`가 숫자(뒤로 가기)도 받음. 확인 명령 통과(테스트 969개). 리뷰 반영: 행마다 새 ref 함수라 다시 그릴 때마다 null이 올라가던 문제(폴링마다 "행이 사라짐"으로 보일 수 있음)를 행 컴포넌트와 고정 ref로 고침 + 시험, 필터 값 목록을 lib 한 곳으로, 삭제 모달은 화면이 `key={name}`으로 그린다고 적음. 받아들임: 200자를 넘는 `q`는 읽을 때만 자르고 URL은 다음 입력 때 고쳐진다(spec은 `status`만 지운다)

- ▶ 4단계 T7 시작 — 목록 hook의 알림 줄을 토스트로 바꾸고 다시 시도·사용량 보기를 붙인다
- ✔ T7 완료 — `hooks/useWorkspaceList.ts`(결과를 토스트 Context `show`로, 문구는 `lib/workspaceToast`, 다시 시도는 누르는 시점의 목록·처리 중으로 `availableActions`를 다시 따져 꺼졌으면 `info` 안내, 중지 성공의 사용량 보기는 `/usage`로 `push`, `remove`는 확인 없이 요청, `onActionStarted` 옵션, `notifyCreated`), `lib/workspaceListReducer.ts`(`busy`만), `WorkspaceListPage.tsx`(알림 줄 제거, T9 전까지 삭제 전 `window.confirm`) + 테스트(토스트·다시 시도·`onActionStarted` 추가, 기존 흐름 단언 유지). 확인 명령 통과(테스트 976개). 리뷰: 고칠 것 없음. 받아들임: 같은 항목이 처리 중일 때 다시 시도를 누르면 "상태가 바뀌어" 안내가 뜬다(spec "켜져 있지 않으면"에 맞음)

- ▶ 5단계 T9 시작 — 목록 화면을 필터 바·표·삭제 모달·토스트로 조립하고 카드를 지운다
- ✔ T9 완료 — `hooks/useWorkspaceTable.ts`(새: 목록·조건·단가를 묶어 행을 만들고, 삭제 모달 대상·켜짐을 렌더마다 계산, 사라지면 렌더 중에 닫음, 초점 규칙), `WorkspaceListPage.tsx`·`.module.css`(hook 하나, 필터 바·표·거른 결과 없음과 조건 지우기, 삭제 모달 `key={name}`, 만들기 성공 토스트), `WorkspaceCard`·`deleteConfirmMessage` 삭제, `WorkspaceTableRow` 타입을 `types/workspace.ts`로, `useWorkspaceFilter`의 `filter`를 같은 값이면 같은 객체로, 표의 행에 `data-row-name`. `WorkspaceListPage.test.tsx`를 표·모달·필터 URL·초점 기준으로 다시 씀(46개). 확인 명령 통과(테스트 990개). 리뷰 반영: 초점이 든 행을 `tr` 구조 대신 `data-row-name`으로 찾음, 삭제 뒤 초점 시험이 모달이 닫힌 뒤의 옮김을 실제로 보게(jsdom은 inert가 없다), 삭제가 시작되지 않을 때·취소 때 행이 필터에서 빠진 경우 시험 추가, plan 결정 표와 문서 목록에 `useWorkspaceTable`, spec 삭제 모달에 "시작되지 않으면 `⋯` 버튼" 한 줄

- ▶ 6단계 T10 시작 — 브라우저 확인(로컬 k3d `k8s-lab` + API + operator)
- ✔ T10 완료 — Playwright로 새 유저를 가입시켜 실제 백엔드에 붙여 확인했다. dev(`:5173`)와 preview(`:4173`) 결과가 같다
  - 표·요금: 만든 직후 "준비 중 · 시간당 100원 · 준비되면 과금", 실행 중 두 행 "시간당 100원"씩 = 사이드바 "실행 중 2개 · 시간당 200원". 중지 중(`status` running)은 단가 그대로, 중지됨은 "과금 없음 · 파일 보존", 삭제 중은 "—"
  - 검색·필터: "LAB2" → lab2만, "2개 중 1개", URL `?q=LAB2`. 필터 중지 → 거른 결과 없음. 새로 고침 뒤 조건 유지, 조건 지우기 → URL `/`·검색칸 초점. 사용량으로 갔다 뒤로 오면 목록
  - 키보드: `⋯` Enter → 첫 항목(중지) 초점, ↓·End 이동, Esc → `⋯` 버튼. 메뉴의 중지 → 초점은 행 이름 칸
  - 토스트: 중지 성공에 "사용량 보기", 마우스를 올린 6.5초 동안 남고 벗어나고 5초 뒤 사라짐. 시작 요청을 막으면 실패 토스트 + "다시 시도"가 6초 뒤에도 남음, 막기를 풀고 다시 시도 → 성공 토스트·초점은 행 이름 칸. "사용량 보기" → `/usage`, 토스트 모두 지워짐
  - 삭제 모달: 열면 입력칸 초점, "LAB2"면 삭제 꺼짐, Esc → `⋯` 버튼 초점, 이름 입력 + Enter → 닫히고 행 이름 칸 초점·"삭제 중", 정리 뒤 행이 사라지자 초점은 목록 제목
  - 360px: 페이지 가로 넘침 0, 표 영역만 332px 스크롤, 이름 열 120px이고 스크롤해도 왼쪽에 고정, 메뉴는 화면 안(x 187, 폭 140)
  - 콘솔 에러·경고: 없음(일부러 막은 요청 1건 제외)
  - 스크립트 착오 하나: 사용량 화면은 lazy라 이동이 끝나기 전에 확인하면 옛 토스트가 남아 보인다. 화면 제목을 기다린 뒤 확인했다(코드 문제 아님)
  - 스크린샷: `/tmp/shots/026/t10-*.png`(준비 중, 실행 중, 거른 결과 없음, 메뉴, 중지·실패 토스트, 삭제 모달, 360px·가로 스크롤·메뉴), preview는 `/tmp/shots/026/preview/`
  - 하지 못한 것: VoiceOver로 토스트 읽힘(자동화 불가, 유저 확인 요청). 열기(새 탭)는 이번에 바뀌지 않아 단위 테스트로 갈음
- ▶ 7단계 T11 시작 — 문서
- ✔ T11 완료 — `console/CLAUDE.md` 고유 모듈(`useWorkspaceList`·`ConsoleLayoutPage`·`NoticeBar` 고침, 토스트·`Modal`·`ActionMenu`·`Table.module.css`·`useWorkspaceFilter`·`useWorkspaceTable` 행 추가), 020 spec의 알림 줄·`confirm`·카드·초점 줄을 026을 가리키는 줄로, 022 spec "성공 알림은 따로 없다"를 토스트로, `design-notes.md` 28.1·28.2와 "한눈에 보기" 두 줄, `roadmap.md` 체크·현재 상태·다음, `getting-started.md` 화면 표의 `/` 행. 확인 명령 통과(테스트 990개). 리뷰 반영: `NoticeBar` 행(만들기 대화상자도 씀), 020의 "위 표", 레이아웃 행에 다시 시도 뒤 초점, 토스트 빼는 규칙 끝까지, design-notes "한눈에 보기" 두 줄을 짧게·28.2에서 주제 밖 문장 제거

- ✔ 코드 리뷰(`/code-review`, 6건: 버그 2, 사소 4) 모두 반영
  - 상태 필터에서 "전체"로 되돌리지 못했다(`parseStatusFilter`가 `all`을 받지 않음). 필터 바에서 `all`을 직접 넘기고 시험 추가. T10은 필터를 고르기만 하고 되돌리지 않아 놓쳤다
  - 검색칸·필터를 URL 값으로 그리는 제어 입력이 router의 transition 때문에 되돌아갈 수 있었다. 지역 값으로 그리고, 이 hook이 쓴 URL 변경은 `location.state`로 표시해 표시 없는 변경만 옮긴다. plan 결정 표와 design-notes 28.3. 실제 Chromium에서 빠른 입력·중간 편집·한글 입력·"전체"로 되돌리기 확인
  - 같은 key로 바뀐 토스트가 마우스 멈춤을 잃었다(T3에서 받아들였던 것). 마우스 멈춤을 새 토스트로 넘기고, 사라진 토스트의 멈춤 기록을 `show`에서 지운다. 시험 추가
  - 열린 `⋯` 메뉴의 항목이 폴링으로 사라지면 초점이 body로 빠졌다. 항목 구성이 바뀌면 닫고 버튼으로 초점. 시험 2개 추가
  - 인자 3개 이상인 함수를 객체 인자로(`failureToast`, `showToast`, `showFailure`, `beginAction`, `setHold`·`onHold`는 `ToastHold`)
  - "사용량 보기"의 `run`에도 `mountedRef` 확인
  - 확인 명령 통과(테스트 995개)

## spec과 달라진 점
- 다시 시도를 건너뛸 때의 안내에 workspace 이름을 넣었다("`{name}`의 상태가 바뀌어 …"). 토스트는 쌓이므로 모든 동작 토스트에 이름을 넣는다는 규칙에 맞췄다. spec 수정함
- 토스트가 넘칠 때 방금 붙인 것은 빼지 않는다. spec "쌓임" 수정함
- 삭제 모달에서 삭제가 시작되지 않으면 `⋯` 메뉴 버튼으로 초점을 옮긴다(모달이 사라져 "그대로 둘" 곳이 없다). spec "삭제 모달" 수정함
- 화면 hook `useWorkspaceTable`을 새로 두었다(page가 hook 하나만 부르는 규칙). plan 결정 표 수정함

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수(page는 hook 하나, components는 hook을 부르지 않는다, 새 `ErrorCode` 없음)
- [x] spec의 정상·에러 케이스를 브라우저에서 확인(T10). VoiceOver 읽힘은 유저 확인 대기
- [x] `npm test` 통과(테스트 990개)
- [x] `npm run preview`, 360px·데스크톱, 브라우저 콘솔 에러·경고 없음
- [x] `docs/getting-started.md` 화면 표 등 문서 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

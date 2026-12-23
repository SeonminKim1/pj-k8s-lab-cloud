# TASK: ui-workspace-table

## 실행 흐름
1. (병렬) T1, T4, T6
2. (병렬) T2, T3
3. (병렬) T5, T8
4. (순차) T7
5. (순차) T9
6. (순차) T10
7. (순차) T11

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- `data`·`errors`는 바뀌지 않는다(PLAN). 그래서 스택 기본 순서의 data·`ErrorCode` 작업이 없다.
- 작업 사이에도 화면은 동작해야 한다. T7에서 hook의 `remove`가 확인 창을 빼므로, T9 전까지는 목록 page가 `window.confirm`을 부른 뒤 `remove`를 부른다(삭제가 확인 없이 나가지 않게). 동작 알림 줄은 T7에서 토스트로 바뀐다.

## 작업
- [ ] T1 [ui-workspace-table] types·lib + 테스트: `types/workspace.ts`(`WorkspaceStatusFilter`, `PriceCell`), `types/toast.ts`(`Toast`, `ToastAction`), `lib/workspaceTable.ts`(`priceCellOf` SPEC 요금 칸 1~7행, `parseStatusFilter`, `matchesFilter`·`filterWorkspaces` 공백·대소문자·200자, `rowActions` 세 경우), `lib/toastQueue.ts`(추가, 같은 `key` 바꾸기와 맨 위로, 3개 넘으면 오래된 성공부터, 지우기, 모두 지우기), `lib/workspaceToast.ts`(SPEC 토스트 두 표의 문구, 동작별 다음 동작 종류) — 선행: 없음
- [ ] T2 [ui-workspace-table] 토스트 hook + 테스트: `hooks/useToasts.ts`(`toastQueue` reducer, 성공 5초 타이머를 목록 키 effect로, 마우스·초점 멈춤을 따로 세기, 탭 숨김에 멈춤, `pathname`이 바뀌면 모두 지우기·쿼리만 바뀌면 유지), `hooks/useToastContext.ts`(`show`·`dismiss`만, 제공자 밖이면 예외). 가짜 시계로 5초·멈춤·다시 세기·StrictMode·언마운트 뒤 타이머 없음 — 선행: T1
- [ ] T3 [ui-workspace-table] Modal·ToastRegion + 테스트: `Modal`(`showModal`, 제목 `aria-labelledby`, 닫기 버튼, `cancel` → `onClose`, 열 때 초점 ref, StrictMode에서 두 번 열지 않기), `ToastRegion`(늘 그리는 `role="status"`, `info`·`error` 글자 구분, 다음 동작·닫기 버튼 이름, 마우스·초점 멈춤 콜백, `prefers-reduced-motion`). 각 `.module.css`는 디자인 값만 — 선행: T1
- [ ] T4 [ui-workspace-table] ActionMenu·표 CSS + 테스트: `ActionMenu`(`aria-haspopup`·`aria-expanded`, `role="menu"`·`menuitem`·`aria-disabled`, 화살표·Home·End, 첫 켜진 항목 또는 첫 항목 초점, Esc는 버튼으로 초점, 바깥 클릭·스크롤·크기 변경에 닫기, `position: fixed` 위치), `Table.module.css`(스크롤 영역, 고정 첫 열 최대 폭과 배경). 각 `.module.css`는 디자인 값만 — 선행: 없음
- [ ] T5 [ui-workspace-table] 레이아웃 연결 + 테스트: `hooks/useWorkspacePricesContext.ts`, `useConsoleLayout.ts`(`useToasts`와 `prices` 반환), `ConsoleLayoutPage.tsx`(토스트·단가 Context 제공, `ToastRegion`, 닫기·다시 시도 뒤 `main`의 `h1`로 초점을 먼저 주고 `run`, 사용량 보기는 초점 없이). `useConsoleLayout.test.ts`·`ConsoleLayoutPage.test.tsx` 고침(경로 이동에 토스트 지움 포함) — 선행: T2, T3
- [ ] T6 [ui-workspace-table] 만들기 결과에 이름 + 테스트: `useWorkspaceCreate.ts`·`WorkspaceCreatePage.tsx`의 `onCreated(name)`. 목록 page는 아직 이름을 쓰지 않는다 — 선행: 없음
- [ ] T7 [ui-workspace-table] 동작 hook 전환 + 테스트: `useWorkspaceList.ts`(알림 대신 `show`, 모든 동작 토스트에 이름, `remove`의 `confirm` 제거, 동작 종류를 실패 처리까지, `retryAction`(최신 목록 ref와 `busyRef`로 `rowActions` 다시 판정, 꺼졌으면 `info`), 중지 성공의 사용량 보기, `onActionStarted` 옵션, `notifyCreated(name)`), `workspaceListReducer.ts`(`busy`만) + 테스트. `useWorkspaceList.test.ts`는 wrapper에 토스트 Provider를 더하고 기존 흐름 단언(처리 중, 다시 읽기, 열기 흐름, 언마운트 정리)을 남긴다. `WorkspaceListPage.tsx`는 알림 줄을 빼고 삭제 전 `window.confirm`(`deleteConfirmMessage`, T9에서 함수와 테스트를 지운다)만 임시로 둔다. `WorkspaceListPage.test.tsx`는 handle 모양·알림 테스트 제거·`confirm` stub만 최소로 고친다(다시 쓰기는 T9). wrapper의 토스트 Provider는 Router 안쪽 — 선행: T1, T5, T6
- [ ] T8 [ui-workspace-table] 필터 hook과 표 컴포넌트 + 테스트: `hooks/useWorkspaceFilter.ts`(URL `q`·`status` 읽기, `replace`로 쓰기, 기본값은 쿼리에서 빼기, 틀린 `status`만 지우기, 200자, `clear`), `WorkspaceFilterBar`·`.module.css`(검색칸 `maxLength` 200, 상태 `<select>`, "N개 중 M개"는 live region 아님), `WorkspaceTable`·`.module.css`(단가는 props로 받는다. Context는 page만 읽는다, `caption`, `th scope`, 이름 칸 `tabIndex=-1`과 실패 사유, 배지, 요금 칸, 주 버튼과 `ActionMenu`, 이름 칸·`⋯` 버튼 콜백 ref 등록, 버튼 이름에 workspace 이름), `WorkspaceDeleteDialog`(`Modal` + 이름 입력, 정확히 같고 삭제가 켜졌을 때만, 꺼졌을 때 안내, Enter) — 선행: T1, T3, T4
- [ ] T9 [ui-workspace-table] 목록 화면 조립 + 테스트: `WorkspaceListPage.tsx`·`.module.css`(필터 바, 표, 거른 결과 없음과 조건 지우기, 빈 목록에서 필터 숨김, 임시 `confirm`을 삭제 모달로, 모달 대상과 삭제 켜짐을 렌더마다 계산, 항목이 사라지면 모달 닫기, 초점 규칙: 동작 시작은 행 이름 칸, 거른 행에서 사라지면 목록 제목, 모달 취소는 `⋯` 버튼 또는 목록 제목, 만들기 성공 토스트), `WorkspaceCard.tsx`·`.module.css`와 `deleteConfirmMessage`(테스트 포함) 삭제. `WorkspaceListPage.test.tsx`를 표·모달·토스트·필터 URL 기준으로 다시 씀 — 선행: T7, T8
- [ ] T10 [ui-workspace-table] 브라우저 확인(`npm run dev` + 로컬 백엔드·operator·k3d): 표와 요금 칸(실행 중, 준비 중, 중지됨, 실패), 행 요금 합과 사이드바 시간당 요금이 같음, 검색·필터와 새로 고침·뒤로 가기, 주 버튼과 `⋯` 메뉴(키보드만으로), 삭제 모달(이름 입력, Esc, 취소 뒤 초점), 토스트(성공 5초·멈춤, 실패 유지, DevTools로 요청을 막아 다시 시도, 사용량 보기, 경로 이동에 지워짐), 360px에서 가로 스크롤·고정 이름 열·메뉴 위치, VoiceOver로 토스트 읽힘, 콘솔 에러·경고 없음, `npm run preview`. 스크린샷을 `implement.md`에 남긴다 — 선행: T9
- [ ] T11 [ui-workspace-table] 문서: `console/CLAUDE.md` 고유 모듈(PLAN "문서"), 020·022 spec의 바뀐 줄을 이 기능을 가리키는 한 줄로, `docs/design-notes.md`(문제 → 선택지 → 결정 → 대가 → 검증, "한눈에 보기" 한 줄), `docs/roadmap.md` 체크·현재 상태, `docs/getting-started.md` 화면 표, `implement.md` 완료 체크리스트 — 선행: T10

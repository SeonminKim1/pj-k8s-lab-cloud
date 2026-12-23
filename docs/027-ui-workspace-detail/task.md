# TASK: ui-workspace-detail

## 실행 흐름
1. (병렬) T1, T3
2. (병렬) T2, T4, T6
3. (순차) T5
4. (순차) T7
5. (순차) T8
6. (순차) T9
7. (순차) T10

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- 작업 사이에도 화면은 동작해야 한다. 상세 경로는 T8에서 처음 생기므로, 그 전에는 목록의 이름을 링크로 바꾸지 않는다(T9).

## 작업
- [ ] T1 [ui-workspace-detail] types·errors·lib + 테스트: `types/workspace.ts`(`WorkspaceDetailView`), `types/usage.ts`(`MonthUsageSelection`), `errors/AppError.ts`(`WORKSPACE_TOKEN_NOT_READY`, `CLIPBOARD_WRITE_FAILED`), `lib/workspaceDetail.ts`(`selectMonthUsage`: 0·1·2개, `first_date`가 D와 같은 날 포함·D보다 이르면 제외(같은 날 지우고 다시 만듦), 다른 이름 제외, 지난 달 이전에 만든 경우, UTC 날짜 경계(로컬 자정 전후). `toDetailView`: 사양 모름·`size` 없음은 "—", 요금은 `priceCellOf`, `url` null, 삭제 중·처리 중·복사 중의 토큰 복사 켜짐. `deletedNameFromState`: 객체·문자열이 아니면 null. `workspaceMenuCurrent`: `/`, `/workspaces/a`, `/usage`. `workspaceDetailPath`), `lib/workspaceToast.ts`(`copyUrl`·`copyToken` 성공·실패 문구, 다시 시도 없음, `retrySkippedToast` 새 문구) — 선행: 없음
- [ ] T2 [ui-workspace-detail] 클립보드 래퍼 + 테스트: `data/clipboardClient.ts`(`writeClipboardText`, `writeClipboardTextFrom(promise)`: `ClipboardItem`이 있으면 클릭 안에서 바로 `write`, 없으면 기다린 뒤 `writeText`, 클립보드 없음·거절은 `CLIPBOARD_WRITE_FAILED`, Promise가 거절되면 그 에러를 그대로, `ClipboardItem` 경로에서 Promise가 거절되면 아무것도 쓰지 않음). 테스트는 `navigator.clipboard`·`ClipboardItem`을 가짜로 — 선행: T1
- [ ] T3 [ui-workspace-detail] 공통 컴포넌트 추출 + 테스트: `components/WorkspaceActions.tsx`(주 버튼 + `⋯` 메뉴, `WorkspaceTable`에서 옮김, 버튼 이름 규칙 그대로, `⋯` 버튼 ref), `components/PriceText.tsx`(요금 칸 문구). `WorkspaceTable.tsx`가 둘을 쓴다. 기존 `WorkspaceTable.test.tsx`가 그대로 통과 — 선행: 없음
- [ ] T4 [ui-workspace-detail] 크기 사양 Context와 사이드바 + 테스트: `useWorkspaceSizes.ts`(전체 Map), `hooks/useWorkspaceSizesContext.ts`(제공자 밖 예외), `useConsoleLayout.ts`(단가 Map `useMemo`, `workspaceMenuCurrent`), `ConsoleLayoutPage.tsx`(사양 Context 제공), `AppSidebar.tsx`(Workspace 메뉴 지금 화면 prop, `aria-current`). 사이드바 합계·표 요금 칸이 그대로인지 기존 테스트로 — 선행: T1
- [ ] T5 [ui-workspace-detail] 이번 달 사용·복사 hook + 테스트: `hooks/useCurrentMonthUsage.ts`(마운트 한 번, 취소, 401, 실패와 `retry`), `hooks/useWorkspaceCopy.ts`(URL 복사, 토큰 복사: 지역 변수만·토큰 null이면 클립보드를 건드리지 않음·404면 `refreshNow`·401은 로그인 이동과 토스트 없음·네트워크 실패 토스트·취소(언마운트)는 토스트 없음·복사 중 `copyingToken`·연타 무시·언마운트 취소, 결과 토스트에 토큰이 없음) — 선행: T1, T2
- [ ] T6 [ui-workspace-detail] `useWorkspaceList` 삭제 이동 + 테스트: 옵션 `onDeleted`(주어지면 성공 토스트 없이, `refreshNow`를 기다리지 않고 부른 뒤 호출. 다시 시도의 성공도 같다. 실패는 그대로 토스트), `notifyDeleted(name)`. 기존 테스트 유지 — 선행: T1
- [ ] T7 [ui-workspace-detail] 상세 hook + 테스트: `hooks/useWorkspaceDetail.ts`(화면 상태: 불러오는 중·실패·찾을 수 없음·상세·갱신 실패, 같은 이름 다시 만듦, 상세 보기 값, 이번 달 선택, 삭제 모달 대상과 렌더 중 닫기, 삭제 성공 → `replace`와 `deletedWorkspace` state, 초점: 동작 시작 → 제목, 모달 취소 → `⋯` 버튼, 항목이 사라짐 → 제목) — 선행: T4, T5, T6
- [ ] T8 [ui-workspace-detail] 상세 화면 조립 + 테스트: `components/WorkspaceOverview.tsx`(`<dl>`, 디스크 "과금하지 않아요"), `components/WorkspaceAccessPanel.tsx`(URL 줄바꿈, 버튼 이름), `components/WorkspaceMonthUsage.tsx`(세 상태·세 경우, 안내와 사용량 보기 링크), `pages/WorkspaceDetailPage.tsx`·`.module.css`(머리·배지·동작, 실패 안내, `NoticeBar`, 카드 두 열/한 열, 찾을 수 없음과 목록으로 링크, 삭제 모달, `h2`), `App.tsx` 라우트(page가 이름을 `key`로 안쪽을 다시 마운트). 페이지 테스트: 이름만 바뀌는 이동, 주소로 바로 열기, 찾을 수 없음, 동작과 토스트, 토큰 복사(가짜 클립보드), 삭제 → 목록 이동 — 선행: T3, T7
- [ ] T9 [ui-workspace-detail] 목록 이름 링크와 삭제 토스트 + 테스트: `WorkspaceTable.tsx` 이름을 `Link`(초점 대상), `useWorkspaceTable.ts`(처음 마운트 때 `deletedWorkspace` → `notifyDeleted`, 제목 초점, 같은 경로·쿼리로 `replace`해 state 지우기, `location.key`로 한 번만(StrictMode 테스트), 이 `replace`가 필터 조건을 바꾸지 않음), `WorkspaceListPage.test.tsx`·`WorkspaceTable.test.tsx` 고침 — 선행: T6, T8
- [ ] T10 [ui-workspace-detail] 브라우저 확인과 문서: `npm run dev` + 로컬 백엔드·operator·k3d에서 목록 → 상세, 주소로 바로 열기·새로 고침, 없는 이름, 상태 변화(시작·중지·실패), 열기, URL·토큰 복사(Chrome·Safari·Firefox, 토큰 null, 복사 중 탭 전환), 이번 달 금액(사용량 화면 workspace별 값과 같음), 삭제 → 목록 토스트·새로 고침에 다시 안 뜸·목록에 옛 상태가 남지 않음, 사이드바 메뉴 표시, 360px·데스크톱, 키보드만으로, 콘솔 에러·경고 없음, `npm run preview`. 스크린샷을 `implement.md`에. 문서: `console/CLAUDE.md` 고유 모듈, 025·026 spec 한 줄, `docs/design-notes.md`("한눈에 보기" 포함), `docs/roadmap.md`, `docs/getting-started.md` 화면 표, `implement.md` 완료 체크리스트 — 선행: T9

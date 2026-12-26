# IMPLEMENT: ui-workspace-detail

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 상세에 쓸 타입·에러·순수 로직, 목록 표의 동작·요금 표시를 공통 컴포넌트로 뺀다
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceDetailView`), `types/usage.ts`(`MonthUsageSelection`), `errors/AppError.ts`(`WORKSPACE_TOKEN_NOT_READY`, `CLIPBOARD_WRITE_FAILED`), `lib/workspaceDetail.ts`(새) + 테스트 17개, `lib/workspaceToast.ts`(복사 토스트, 다시 시도 안내 문구). 확인 명령 통과(전체 테스트 1014개)
- ✔ T3 완료 — `components/WorkspaceActions.tsx`(주 버튼 + `⋯` 메뉴, 주 버튼 크기 `size` prop), `components/PriceText.tsx`(요금 문구)를 `WorkspaceTable.tsx`에서 옮김. CSS도 함께 옮김. 새 테스트 2파일, 기존 표 테스트 그대로 통과(전체 1022개)
- ■ 1단계 완료 — 다음: 2단계 T2(클립보드 래퍼)
- ▶ 2단계 (병렬) T2, T4, T6 시작 — 클립보드 래퍼, 크기 사양 Context와 사이드바, 삭제 뒤 이동 옵션
- ✔ T2 완료 — `data/clipboardClient.ts`(새, `writeClipboardText`·`writeClipboardTextFrom`) + 테스트 9개(전체 1031개). PLAN·TASK의 함수 이름을 코드에 맞춤
- ✔ T4 완료 — `useWorkspaceSizes`(크기 목록 전체 Map), `useWorkspaceSizesContext`(새), `useConsoleLayout`(단가 Map을 `useMemo`로, `workspaceMenuCurrent`), `ConsoleLayoutPage`(사양 Context 제공), `AppSidebar`(Workspace 메뉴를 `Link` + `aria-current` prop으로). 테스트 1033개 통과
- ✔ T6 완료 — `useWorkspaceList`에 옵션 `onDeleted`(삭제 성공 때 토스트 없이 `void refreshNow()` 뒤 호출, 다시 시도 성공 포함)와 `notifyDeleted` 추가. 테스트 6개(전체 1039개)
- ■ 2단계 완료 — 다음: 3단계 T5(이번 달 사용·복사 hook)
- ▶ 3단계 T5 시작 — 이번 달 사용 조회와 URL·토큰 복사 hook
- ✔ T5 완료 — `hooks/useCurrentMonthUsage.ts`(새, 마운트 한 번·`retry`·401), `hooks/useWorkspaceCopy.ts`(새, URL·토큰 복사, 토큰은 Promise 안에서만, 404면 목록 다시 부르기) + 테스트 17개(StrictMode 포함, 전체 1056개)
- ■ 3단계 완료 — 다음: 4단계 T7(상세 hook)
- ▶ 4단계 T7 시작 — 상세 화면의 상태·동작·초점을 묶는 hook
- ✔ T7 완료 — `hooks/useWorkspaceDetail.ts`(새): 목록 폴링에서 이름으로 고른 화면 상태, 상세 보기 값과 이번 달 선택, 삭제 모달 대상, 초점(동작 시작·모달·항목 사라짐), 삭제 성공 이동. 테스트 14개(전체 1070개). 리뷰에서 나온 "이름만 바뀌는 이동"은 T8에서 `key`로 막는다(PLAN에 추가)
- ■ 4단계 완료 — 다음: 5단계 T8(상세 화면 조립)
- ▶ 5단계 T8 시작 — 상세 컴포넌트·page·라우트
- ✔ T8 완료 — `components/WorkspaceOverview`·`WorkspaceAccessPanel`·`WorkspaceMonthUsage`·`DetailCard.module.css`(새), `pages/WorkspaceDetailPage`(새, 이름을 `key`로 본문 다시 마운트), `App.tsx` 라우트, `MonthUsageView`를 `types/usage.ts`로. 테스트 14개(전체 1084개). 브라우저 확인과 스크린샷은 T10
- ■ 5단계 완료 — 다음: 6단계 T9(목록 이름 링크와 삭제 토스트)
- ▶ 6단계 T9 시작 — 목록 이름을 상세 링크로, 상세에서 삭제하고 왔을 때 목록에서 성공 토스트
- ✔ T9 완료 — `components/WorkspaceTable`(이름을 `Link`로, 등록은 ref 객체 + layout effect), `hooks/useWorkspaceTable`(`deletedWorkspace` → `notifyDeleted`·제목 초점·같은 경로·쿼리로 `replace`해 state 지움, `location.key`로 한 번만), `test/navigationHarness`(처음 위치 state). 테스트 6개(전체 1090개): 링크 주소, 삭제 토스트·조건 유지·StrictMode 한 번·모양 다른 state, 상세 → 실제 목록 화면 토스트
- ■ 6단계 완료 — 다음: 7단계 T10(브라우저 확인과 문서)
- ▶ 7단계 T10 시작 — 브라우저 확인과 문서
- ✔ T10 완료 — Playwright로 새 유저를 가입시켜 로컬 k3d `k8s-lab` + API + operator에 붙여 확인했다. dev(`:5173`)와 preview(`:4173`) 결과가 같다
  - 목록 → 상세: 이름 링크에 키보드 초점(Tab, `href=/workspaces/lab1`)을 두고 Enter → 상세. 사이드바 Workspace `aria-current="true"`. 머리(배지·열기·`⋯`), 개요(0.5 vCPU·1 GiB·5 GiB "과금하지 않아요"·시간당 100원), 접속, 이번 달 사용
  - 주소로 바로 열기와 새로 고침: 그대로 상세. 없는 이름(`/workspaces/nope`): "workspace를 찾을 수 없어요"와 목록 링크
  - 복사: Chromium에서 URL이 클립보드에 그대로, 토큰은 43자가 클립보드에 들어가고 페이지 DOM에는 없음. 성공 토스트에 토큰 없음. 토큰 null 응답(요청을 바꿔서) → "아직 준비되지 않았어요" 실패 토스트. WebKit·Firefox 엔진(둘 다 `ClipboardItem` 있음)에서도 URL·토큰 복사 성공 토스트
  - 상태 변화: 상세의 `⋯` → 중지 → 초점은 제목, 중지 토스트(사용량 보기), "중지 중" → 시작 버튼
  - 이번 달 금액: 일 집계가 돈 뒤 상세 "3분 · 5.07원" = 사용량 화면 lab1 행 "3분 · 5.07원"
  - 삭제: 상세 모달에 이름 입력 → 목록(`/`)으로, 제목 초점, `history.state` 비움, 토스트 "lab2 삭제를 요청했어요…", 목록의 lab2는 "삭제 중"(옛 상태가 아님). 뒤로 가기 → 그 앞 화면(`/workspaces/lab1`), 새로 고침 → 토스트 없음
  - 360px: 페이지 가로 넘침 0, 카드 한 열, URL 줄바꿈. 데스크톱은 카드 두 열
  - 콘솔 에러·경고: Chromium·WebKit 없음. Firefox는 Pretendard 글꼴 파일 경고("name records are not sorted")만 있다(패키지 글꼴 문제, 이번 변경과 무관)
  - 고친 것: 사용이 없을 때 금액이 "0원"이라 같은 화면 상단바("0.00원")와 표기가 달랐다. `formatAmount`로 "0.00원"에 맞추고 SPEC을 고쳤다
  - 스크린샷: `/tmp/shots/027/`(detail-running, detail-copied, detail-notfound, detail-stopped, detail-360, detail-delete-modal, list-after-delete, list-link-focus, detail-copy-webkit·firefox, preview-usage)
  - 하지 못한 것: 실제 Safari·Chrome에서 복사(Playwright 엔진만 확인)와 Chrome의 "복사 중 탭 전환"(헤드리스는 탭이 숨지 않는다). 유저 확인 요청
  - 문서: `console/CLAUDE.md` 고유 모듈(상세 page·hook, 클립보드·복사, 이번 달 사용 행 추가, `useWorkspaceList`·레이아웃·사이드바·`useWorkspaceTable` 고침), 025 spec 상세 줄, 026 spec 다시 시도 문구 두 곳, `design-notes.md` 29.1~29.3과 "한눈에 보기" 세 줄, `roadmap.md`, `getting-started.md` 화면 표
  - 리뷰 반영: design-notes "한눈에 보기"의 확인 범위를 엔진별로 나눠 씀, 29.3 대가의 브라우저 제약은 확인하지 않은 문서 기준임을 밝히고 실패 문구를 실제 문구로, 실제 Safari·Chrome 확인을 체크리스트의 별도 미완료 항목으로
- ■ 7단계 완료 — 다음: `/code-review` 뒤 PR
- ✔ 코드 리뷰(`/code-review`, 4건 모두 사소) 2건 반영, 2건 넘김. 확인 명령 통과(테스트 1091개)
  - 반영: 상세에서 삭제가 받아들여진 뒤 이동이 반영되기 전 버튼이 잠깐 다시 켜졌다(T6에서 받아들였던 것). `onDeleted`로 옮길 때는 처리 중을 풀지 않는다(hook이 화면과 함께 언마운트된다). 시험을 "처리 중이 남고 다시 삭제가 시작되지 않음"으로 바꿈
  - 반영: 클립보드가 없는 브라우저(보안 출처가 아님 등)에서도 토큰을 받아 온 뒤 실패했다. `writeClipboardTextFrom`이 Promise 대신 함수(`load`)를 받아, 쓸 수 없으면 부르지 않는다. 래퍼·hook 시험 추가
  - 넘김: 목록이 state를 지우는 `replace`가 바로 뒤의 필터 입력을 되돌린다는 지적. 필터의 `replace`가 뒤에 반영되므로 마지막 URL은 필터 값이고, 상세는 해시 없이 옮긴다
  - 넘김: 같은 날 지우고 다시 만든 경우의 이번 달 금액(SPEC에서 받아들임). 제안된 "마지막 사용일이 만든 날이면 안내"는 오늘 만들어 오늘 쓴 보통 경우까지 안내로 바꾼다

## spec과 달라진 점
- PLAN의 `isWorkspaceMenuPath`(boolean)를 `workspaceMenuCurrent`(`aria-current` 값: 목록 `page`, 상세 `true`)로 바꿨다. 상세는 Workspace 메뉴 아래 화면이지 그 메뉴의 화면이 아니라서 `page`가 아니다. plan.md·task.md도 고쳤다
- 사용이 없을 때 금액을 "0원"에서 "0.00원"으로 바꿨다(T10). 상단바·사용량 화면의 `formatAmount` 표기와 맞춘다. spec.md도 고쳤다
- 목록 이름 칸의 초점 대상 등록을 콜백 ref에서 ref 객체 + layout effect로 바꿨다. react-router `Link`가 받은 ref를 렌더마다 새로 합쳐(`mergeRefs`) 콜백 ref면 폴링으로 다시 그릴 때마다 null이 와서, "null은 행이 사라질 때만" 규칙(026)이 깨진다

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수
- [x] spec의 정상·에러 케이스를 브라우저에서 확인(`npm run dev`, T10, Playwright 엔진)
- [x] 실제 Safari·Chrome에서 토큰 복사와 복사 중 탭 전환(2026-12-27 유저 확인)
- [x] `npm run typecheck`·`npm test`·`npm run build` 통과
- [x] `npm run preview`, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음(Firefox 글꼴 경고 제외)
- [x] `docs/getting-started.md` 화면 표 등 관련 문서 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 토큰 복사의 브라우저 한계(PLAN에서 받아들임): Chrome은 상세를 받는 동안 탭을 바꾸면 쓰기가 막힌다. Firefox 127 미만은 `ClipboardItem`이 없어 응답 뒤 `writeText`로 쓰는데, 클릭 뒤 약 5초가 지나면 막힌다. 둘 다 `CLIPBOARD_WRITE_FAILED` 토스트로 보인다

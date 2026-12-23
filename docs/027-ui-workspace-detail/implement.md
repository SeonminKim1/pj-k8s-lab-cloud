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

## spec과 달라진 점
- PLAN의 `isWorkspaceMenuPath`(boolean)를 `workspaceMenuCurrent`(`aria-current` 값: 목록 `page`, 상세 `true`)로 바꿨다. 상세는 Workspace 메뉴 아래 화면이지 그 메뉴의 화면이 아니라서 `page`가 아니다. plan.md·task.md도 고쳤다
- 목록 이름 칸의 초점 대상 등록을 콜백 ref에서 ref 객체 + layout effect로 바꿨다. react-router `Link`가 받은 ref를 렌더마다 새로 합쳐(`mergeRefs`) 콜백 ref면 폴링으로 다시 그릴 때마다 null이 와서, "null은 행이 사라질 때만" 규칙(026)이 깨진다

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 정상·에러 케이스를 브라우저에서 확인(`npm run dev`)
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview`, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] `docs/getting-started.md` 화면 표 등 관련 문서 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- 토큰 복사의 브라우저 한계(PLAN에서 받아들임): Chrome은 상세를 받는 동안 탭을 바꾸면 쓰기가 막힌다. Firefox 127 미만은 `ClipboardItem`이 없어 응답 뒤 `writeText`로 쓰는데, 클릭 뒤 약 5초가 지나면 막힌다. 둘 다 `CLIPBOARD_WRITE_FAILED` 토스트로 보인다

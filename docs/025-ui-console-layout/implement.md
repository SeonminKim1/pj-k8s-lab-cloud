# IMPLEMENT: ui-console-layout

## 진행 기록
- ▶ 1단계 (병렬, 하나씩) T1 시작 — 요약 계산과 월 금액 표시의 타입·순수 함수
- ✔ T1 완료 — `types/workspace.ts` `WorkspaceSummary`, `types/usage.ts` `MonthlyTotal`, `lib/workspaceSummary.ts`(`summarizeWorkspaces`, `pricesBySize`) + 테스트 9개, `lib/usageFormat.ts` `formatMonthUsageLabel` + 테스트. 확인 명령 통과(테스트 747개). 리뷰 반영: 크기 목록 → 단가 `Map` 변환을 hook이 아니라 lib의 `pricesBySize`로 두고 테스트했다
- ▶ T2 시작 — 폴링만 맡는 `useWorkspacePolling`을 기존 hook 옆에 새로 만든다(기존 hook은 T3에서 고친다)
- ✔ T2 완료 — `lib/workspacePollingReducer.ts`(폴링 상태 4필드와 동작 4개) + 테스트 8개, `hooks/useWorkspacePolling.ts`(`state`·`retry`·`reload`·`refreshNow`) + 테스트 25개(원본 폴링 시험 20개를 이름 그대로 옮김, 새 `refreshNow` 시험 5개). 옮기기 전 `useWorkspaceList.test.ts`의 describe·it 이름 58줄을 `/tmp/wl-tests-before.txt`에 저장했다(T3에서 비교). 확인 명령 통과(테스트 780개). 리뷰 반영: reducer `loaded`에 `...state`를 남겼다(필드를 더해도 사라지지 않게), 기다리는 중 `reload`가 오면 옛 promise가 끝나는 시험을 더했다
- ▶ 2단계 (병렬, 하나씩) T3 시작 — `useWorkspaceList`를 Context의 폴링에 연결하고 동작·알림만 남긴다
- ✔ T3 완료 — 새 `hooks/useWorkspacePollingContext.ts`(제공자 밖이면 예외). `useWorkspaceList.ts`는 폴링을 빼고 Context를 읽는다(`refreshNow`를 기다리는 곳 셋, 의존성은 안정된 `refreshNow`·`retry`·`reload`만, `state`는 폴링 상태와 동작 상태를 `useMemo`로 합침). `workspaceListReducer.ts`는 `busy`·`notice`만 남기고 `WorkspaceListState`를 두 상태의 합으로 바꿨다. `ConsoleLayoutPage.tsx`가 Context를 제공한다(T7 전까지 hook 둘). 테스트: 동작 시험은 `Host`(실제 폴링 제공) 안의 `ListProbe`만 켜고 끄는 감싸개로 옮겼고, 원본 이름 58줄이 두 파일에 모두 있는 것을 스크립트로 비교했다. 새 시험 4개(상태 합치기, retry·reload 전달, 목록 화면을 내려도 폴링 계속, 제공자 밖 예외). "동작 중 언마운트" 시험은 목록 쪽만 내리고 폴링이 이어지는 것까지 본다. reducer 시험 두 개('목록이 바뀌어도 처리 중은 유지된다', '목록 갱신은 알림을 지우지 않는다')는 reducer가 목록 동작을 받지 않아 일어날 수 없게 되어 지웠다. `ConsoleLayoutPage.test.tsx`에 폴링 mock 추가. 확인 명령 통과(테스트 755개). 리뷰: 고칠 것 없음. reducer 이름 `workspaceListReducer`는 목록 화면 hook(`useWorkspaceList`)의 상태라는 뜻으로 그대로 둔다

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙(page는 hook 하나, components는 표시만) 준수, 새 `ErrorCode` 없음
- [ ] SPEC의 화면 상태·사용자 동작·에러 케이스를 브라우저에서 확인(T8)
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] 문서 갱신(`console/CLAUDE.md`, 020·023 spec, `docs/design-notes.md`, `docs/roadmap.md`, `docs/getting-started.md` 화면 표 확인)
- [ ] task.md 체크리스트 모두 완료

## 메모
- 없음

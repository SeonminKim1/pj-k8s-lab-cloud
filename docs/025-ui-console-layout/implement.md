# IMPLEMENT: ui-console-layout

## 진행 기록
- ▶ 1단계 (병렬, 하나씩) T1 시작 — 요약 계산과 월 금액 표시의 타입·순수 함수
- ✔ T1 완료 — `types/workspace.ts` `WorkspaceSummary`, `types/usage.ts` `MonthlyTotal`, `lib/workspaceSummary.ts`(`summarizeWorkspaces`, `pricesBySize`) + 테스트 9개, `lib/usageFormat.ts` `formatMonthUsageLabel` + 테스트. 확인 명령 통과(테스트 747개). 리뷰 반영: 크기 목록 → 단가 `Map` 변환을 hook이 아니라 lib의 `pricesBySize`로 두고 테스트했다
- ▶ T2 시작 — 폴링만 맡는 `useWorkspacePolling`을 기존 hook 옆에 새로 만든다(기존 hook은 T3에서 고친다)
- ✔ T2 완료 — `lib/workspacePollingReducer.ts`(폴링 상태 4필드와 동작 4개) + 테스트 8개, `hooks/useWorkspacePolling.ts`(`state`·`retry`·`reload`·`refreshNow`) + 테스트 25개(원본 폴링 시험 20개를 이름 그대로 옮김, 새 `refreshNow` 시험 5개). 옮기기 전 `useWorkspaceList.test.ts` 시험 이름 58개를 `/tmp/wl-tests-before.txt`에 저장했다(T3에서 비교). 확인 명령 통과(테스트 780개). 리뷰 반영: reducer `loaded`에 `...state`를 남겼다(필드를 더해도 사라지지 않게), 기다리는 중 `reload`가 오면 옛 promise가 끝나는 시험을 더했다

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

# TASK: ui-workspace-capacity-guide

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

## 작업
위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 `(리뷰)` 작업은 없다. 금액은 표시만 하고 계산은 기존 `summarizeWorkspaces`를 쓴다.

- [x] T1 [ui-workspace-capacity-guide] lib: `workspaceCapacity.ts`(`remainingCapacity`·`capacityBySize`·`capacityGuideView`), 사이드바 글자를 `summaryRunningText`로 옮김(`AppSidebar`가 씀) + 테스트(SPEC 예 3·1·0, 0에서 자르기, 한도 0, 요청 0 "제한 없음", 모두 0개 문장, 빈 크기 목록, 쿼터 상태 넷 × 크기 유무, 요약 줄 세 경우) — 선행: 없음
- [x] T2 [ui-workspace-capacity-guide] 카드와 목록 화면: `WorkspaceCapacityGuide` + `useWorkspaceTable`의 `guide` + `WorkspaceListPage` 연결, 컴포넌트·목록 화면 테스트(`tree()`에 쿼터·크기 제공자 추가, 빈 목록·필터 결과 없음에도 카드, 불러오는 중·실패에는 없음). 브라우저에서 360px·1280px 스크린샷 — 선행: T1
- [x] T3 [ui-workspace-capacity-guide] 상단바와 E2E·문서: 768px 미만 제품 이름 숨김(360px 스크린샷), `e2e/layout.spec.ts` 카드 확인, `npm run e2e`(로컬 k8s-lab-app), 스택 추가 완료 항목. `docs/ui-design.md`(목록 화면 카드, 좁은 화면 상단바), `console/CLAUDE.md` 고유 모듈(`workspaceCapacity`, `useWorkspaceTable`), `docs/getting-started.md` 화면 표, `docs/design-notes.md`(38절, "한눈에 보기"), `docs/roadmap.md` — 선행: T2

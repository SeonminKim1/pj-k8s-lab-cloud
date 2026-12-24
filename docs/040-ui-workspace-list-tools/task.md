# TASK: ui-workspace-list-tools

## 실행 흐름
1. (병렬) T1, T3
2. (순차) T2
3. (순차) T4
4. (순차) T5
5. (순차) T6

## 작업
위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 `(리뷰)` 작업은 없다. 요금 정렬은 기존 `priceCellOf`를 읽기만 한다.

화면 작업은 레이어가 아니라 기능 단위(정렬 / 크기·조건 지우기)로 나눈다. 컴포넌트 props와 페이지 연결이 한 커밋에 있어야 커밋마다 typecheck가 통과한다.

- [x] T1 [ui-workspace-list-tools] types·lib: `WorkspaceSort` 타입, `workspaceTable.ts`의 정렬(`parseSortParam`·`sortParamOf`·`nextSort`·`sortWorkspaces`·상태 순위·요금 값)과 크기(`WorkspaceFilter.size`, `parseSizeParam`, `sizeFilterOptions`, 거르기·기본값 판정) + 테스트 — 선행: 없음
- [x] T2 [ui-workspace-list-tools] hook: `useWorkspaceFilter`에 정렬·크기(draft, URL 쓰기, 틀린 값 지우기, 크기 값마다 한 번 판정, 고른 값은 판정 안 함, `clear`는 정렬 유지) + 테스트 — 선행: T1
- [x] T3 [ui-workspace-list-tools] `ActionMenu`: 열린 동안 버튼 자리가 바뀌면 닫기(rAF, 메뉴 안 초점은 버튼으로), 머리 주석 + 테스트 — 선행: 없음
- [x] T4 [ui-workspace-list-tools] 정렬 화면: `useWorkspaceTable`(정렬된 행, 행 순서가 바뀔 때 초점 되돌리기), `WorkspaceTable` 머리 버튼·`aria-sort`, `WorkspaceListPage` 연결 + 컴포넌트·화면 테스트 — 선행: T2
- [x] T5 [ui-workspace-list-tools] 크기 필터·조건 지우기 화면: `useWorkspaceTable`(`validSizes`, 크기 선택지), `WorkspaceFilterBar` 크기 select·조건 지우기, `WorkspaceListPage`(결과 0개 안내 버튼 빼기) + 컴포넌트·화면 테스트. Chromium·WebKit·Firefox × 360·1280px 스크린샷, 로컬 k3d에서 상태 정렬을 켜 두고 workspace를 중지·시작해 폴링으로 순서가 바뀔 때 초점·열린 메뉴 확인 — 선행: T3, T4
- [x] T6 [ui-workspace-list-tools] E2E와 문서: `e2e/layout.spec.ts`(가짜 목록 순서 바꾸기, 상태 머리 정렬, 넘침), `npm run e2e`(로컬 k8s-lab-app), 스택 추가 완료 항목. 026 SPEC(결과 0개 안내, 검색·필터 표), 037 SPEC(`ActionMenu` 닫힘), `docs/ui-design.md`(정렬 머리), `console/CLAUDE.md` 고유 모듈(`useWorkspaceFilter`, `workspaceTable`, `ActionMenu`, `useWorkspaceTable`), `docs/getting-started.md` 화면 표, `docs/design-notes.md`(39절, "한눈에 보기"), `docs/roadmap.md` — 선행: T5

## 변경: 2026-12-25 작업 진행
- T1~T6 모두 완료. T4의 "행 순서가 바뀔 때 초점 되돌리기"는 React가 하므로 코드 없이 회귀 테스트만 두었다(plan.md "변경").
- T5의 세 브라우저 확인은 로컬 k3d에서 API로 중지·시작해 실제 폴링으로 순서를 바꿔 했다.

# TASK: ui-console-polish

## 실행 흐름
1. (병렬) T1, T3, T4
2. (순차) T2
3. (순차) T5

## 작업
위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 `(리뷰)` 작업은 없다.

- [ ] T1 [ui-console-polish] 공통 컴포넌트: `Button` 크기 `icon`, `ActionMenu`의 `trigger`·`buttonSize`·`header`·`describedBy`와 위치 상자 + 테스트(기존 `⋯` 메뉴 테스트는 위치 테스트만 바깥 상자 기준으로 고치고 나머지는 그대로 통과) — 선행: 없음
- [ ] T2 [ui-console-polish] 계정 메뉴: `useConsoleLayout`의 `showUsage`, `AppTopBar` 계정 메뉴, `AppSidebar` 계정 줄 제거, `ConsoleLayoutPage` 연결 + 컴포넌트·레이아웃 테스트(상태별 머리·항목, 사용량 보기 이동, 로그아웃, 내 정보 다시 시도). 브라우저에서 360px·1280px 확인 — 선행: T1
- [ ] T3 [ui-console-polish] 본문 왼쪽 정렬·1280px, 상태 필터 모양. 고치기 전·후 화면을 Chromium·WebKit으로 찍어 확인 — 선행: 없음
- [ ] T4 [ui-console-polish] `SizeTag`(표·상세 개요), 열기 버튼 "JupyterLab 열기 ↗" + 테스트, E2E `smoke.spec.ts` 버튼 이름 — 선행: 없음
- [ ] T5 [ui-console-polish] 확인과 문서: `npm run e2e`(로컬 k8s-lab-app), 스택 추가 완료 항목(preview, 360px·데스크톱, 콘솔 경고, web-design-guidelines 점검). 025·026·027 SPEC, `docs/ui-design.md`, `console/CLAUDE.md` 고유 모듈(`ActionMenu`·`AppSidebar`·`AppTopBar`·`SizeTag`), `docs/getting-started.md` 화면 표(바뀌면), `docs/design-notes.md`(메뉴 머리를 `role="menu"` 바깥에 두고 설명으로 알린 결정, "한눈에 보기" 한 줄), `docs/roadmap.md`(체크, 한 것 한 줄, 현재 상태) — 선행: T2, T3, T4

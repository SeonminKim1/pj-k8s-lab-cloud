# TASK: ui-console-width-color

## 실행 흐름
1. (병렬) T1, T2, T3 — 서로 다른 파일이다. 작업 확인을 하나씩 받으므로 이 순서로 진행한다
2. (순차) T4

## 작업
- [ ] T1 [ui-console-width-color] 목록 열 폭: `WorkspaceTable.module.css` 비율 열 + 동작 150px, `e2e/layout.spec.ts`에 1280px 표 가로 스크롤 없음 검사. 1280 · 1440 · 1920 · 360px 실측(동작 열 폭, 표 넘침, 긴 이름·실패 배지) — 선행: 없음
- [ ] T2 [ui-console-width-color] 사용량 열 폭: `UsageWorkspaceTable.module.css` 비율 열 + 비중 막대 120~240px. 표 최소 폭 960 · 900px. 1024 · 1440 · 1920 · 360px 실측(막대 폭, 긴 값 넘침, 페이지 넘침) — 선행: 없음
- [ ] T3 [ui-console-width-color] 색 토큰: `--color-level`·`--color-limit-text`·`--color-limit-bar`, 유형 막대·쿼터 닿음(카드·사이드바) + 색 검사 통과. 목록·요금·사용량 화면을 시안과 비교 — 선행: 없음
- [ ] T4 [ui-console-width-color] 확인과 문서: `npm run e2e`, `npm run preview`, 브라우저 콘솔, 화면 점검(`web-design-guidelines`). `docs/ui-design.md`, 024 SPEC 색 표, 029 · 052 · 053 SPEC 한 줄씩, design-notes(52.3 줄 + 54절, "한눈에 보기"), 로드맵 — 선행: T1, T2, T3

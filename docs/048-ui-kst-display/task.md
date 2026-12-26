# TASK: ui-kst-display

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

## 작업
- [x] T1 [ui-kst-display] 한국 시간 lib: `koreaTime.ts`, `dateFormat`·`usageMonth`·`monthUsageSelection`·`workspaceDetail`, `vite.config.ts`의 `TZ=UTC` + 단위 테스트 — 선행: 없음(화면 확인은 `domain-usage-kst-day` T3 뒤)
- [x] T2 [ui-kst-display] 화면과 hook: `useUsage`·`useWorkspaceTable`의 `currentKoreaMonth`, `UsageSummary`·`WorkspaceTable` 문구, 주석의 UTC + 화면 테스트("UTC" 없음) — 선행: T1
- [x] T3 [ui-kst-display] 문서와 확인: `docs/getting-started.md` 화면 표, `console/CLAUDE.md`, 로드맵(047과 함께 체크), `docs/design-notes.md`(047·048), 로컬 k3d에서 UTC 시간대 브라우저로 스크린샷 — 선행: T2, `domain-usage-kst-day` T4

- 위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 작업 리뷰는 하지 않는다.

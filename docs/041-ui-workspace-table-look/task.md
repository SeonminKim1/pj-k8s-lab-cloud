# TASK: ui-workspace-table-look

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4
5. (순차) T5

## 작업
- [x] T1 [ui-workspace-table-look] types·lib: `WorkspaceTableRow`의 `createdAt`·`logo`, `formatRelativeTime`·`formatLocalDate`·`createdAtViewOf`, `logoOf` + 테스트(경계값: 59초·60초, 59분·60분, 23시간·24시간, 29일·30일, 미래 시각) — 선행: 없음
- [x] T2 [ui-workspace-table-look] hook: `useMinuteClock`(60초마다, 언마운트 해제) + `renderHook` 테스트(가짜 타이머). `useWorkspaceTable` 행에 연결하고, 목록 화면 테스트(`WorkspaceListPage.test.tsx`)는 Date만 가짜로 고정해 만든 시각 칸 기대값을 상대 시각으로 바꾸고 1분 뒤 글자가 바뀌는 경우를 더한다 — 선행: T1
- [x] T3 [ui-workspace-table-look] 상태 배지·상태 칸: `tokens.css` info 색, `StatusBadge` 폭·색, 상태 칸 두 줄(사유 색) + 컴포넌트 테스트(038의 "·" 테스트를 두 줄 배치 기대값으로 바꿈) — 선행: T2
- [x] T4 [ui-workspace-table-look] 이름 칸 로고, 동작 버튼 아이콘·폭, 만든 시각 `<time>`, 동작 머리 오른쪽 맞춤 + 컴포넌트 테스트(`WorkspaceActions`의 보이는 글자, 표의 행 글자·`<time>` 제목·로고, 상세 화면 버튼) — 선행: T3
- [x] T5 [ui-workspace-table-look] 브라우저 확인(목록과 상세 머리, 360px·1280px, 로컬 k3d에서 `npm run e2e`), 문서 갱신(024 색 표, `docs/ui-design.md`, 026·037·038 SPEC, `console/CLAUDE.md` 해당 행, `docs/design-notes.md`·로드맵), `implement.md` — 선행: T4

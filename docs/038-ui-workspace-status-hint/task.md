# TASK: ui-workspace-status-hint

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4

## 작업
위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 `(리뷰)` 작업은 없다.

- [x] T1 [ui-workspace-status-hint] types·lib: `TableStatusHint` 타입 추가(행 필드 교체는 T3), `FAILURE_SHORT_LABELS`·`failureShortLabel`·`tableStatusHintOf` + 테스트(짧은 사유 표, 문장 표와 키 일치, 8자 이내, 행 안내 판정) — 선행: 없음
- [x] T2 [ui-workspace-status-hint] components: `InfoTip` + 테스트(열기·닫기, Esc 초점 무관·번짐 막기, 바깥 누르기에서 버튼·풍선 제외, Tab, 스크롤·크기 변경, 채운 뒤 높이로 위치(위로·오른쪽 맞춤), 늘 있는 `role="status"`와 열 때만 다음 틱 채우기, 열린 동안 문장 바뀜, `onRemovedWithFocus`) — 선행: 없음
- [x] T3 [ui-workspace-status-hint] 표 연결: `WorkspaceTableRow`의 `failureText`·`idleStopped`를 `hint`로 교체, `useWorkspaceTable`의 `hint`, `WorkspaceTable` 이름 칸·상태 칸, ⓘ가 사라질 때 이름 링크로 초점 + 컴포넌트·목록 화면 테스트. 브라우저(Chromium·WebKit·Firefox)에서 360px·1280px 화면과 초점 옮기기 확인 — 선행: T1, T2
- [x] T4 [ui-workspace-status-hint] E2E와 문서: `e2e/layout.spec.ts`(행 검사는 닫힌 채, 연 뒤에는 풍선 상자만 재 화면 안인지), `npm run e2e`(로컬 k8s-lab-app), 스택 추가 완료 항목. 026·036 SPEC, `docs/ui-design.md`(공통 컴포넌트 `InfoTip`), `console/CLAUDE.md` 고유 모듈(`InfoTip`, `workspaceStatus`, `WorkspaceTable` 초점), `docs/getting-started.md` 화면 표, `docs/design-notes.md`(37절, "한눈에 보기"), `docs/roadmap.md` — 선행: T3

# TASK: ui-workspace-idle-reason

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

- 새 `ErrorCode`·hook 흐름이 없어 스택 기본 순서를 셋으로 줄였다: 타입·데이터(T1) → 표시 조건(T2) → 화면·문서(T3).
- 작업마다 `console/`에서 `npm run lint`·`npm run format`·`npm run typecheck`·`npm test`가 통과해야 한다. T3는 `npm run build`도.
- 위험한 작업(독립 리뷰)은 없다(응답 필드 하나를 읽어 보이기만 한다).

## 작업
- [x] T1 [ui-workspace-idle-reason] types·data: `StopReason`, `Workspace.stopReason`, repository 좁히기(모르는 문자열 → null). 기존 테스트의 `Workspace` 객체에 `stopReason: null`. `workspaceRepository.test.ts`에 받는 값 표의 행마다. 콘솔 예시 목록에 `idle` 항목 — 선행: 없음
- [x] T2 [ui-workspace-idle-reason] lib·hook: `isIdleStopped` + 테스트(표시 상태별), 상세 뷰·표 행의 `idleStopped` + `workspaceDetail.test.ts` — 선행: T1
- [x] T3 [ui-workspace-idle-reason] components·pages: 목록 이름 칸·상세 머리 아래 안내와 CSS, `WorkspaceTable.test.tsx`·`WorkspaceDetailPage.test.tsx`·`WorkspaceListPage.test.tsx`. 로컬 k3d에서 유휴 중지 상태를 만들어 브라우저로 목록·상세(360px 포함)를 확인하고, 다시 시작하면 사라지는지 본다. 문서(`getting-started.md` 화면 표, `console/CLAUDE.md`, 026·027 SPEC 행, 로드맵, `design-notes.md`) — 선행: T2

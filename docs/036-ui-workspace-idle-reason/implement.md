# IMPLEMENT: ui-workspace-idle-reason

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 응답의 `stop_reason`을 `Workspace.stopReason`으로 받는다.
- ✔ T1 완료 — `types/workspace.ts`(`StopReason`, `stopReason`), `data/workspaceRepository.ts`(모르는 값 → null), 콘솔 예시 목록에 `idle` 항목(`idleStoppedWorkspaceResponseExample`), 기존 테스트 fixture 14개 파일에 `stopReason: null`. 확인 명령 통과(테스트 1249개).
- ■ 1단계 완료 — 다음: 2단계 T2 (표시 조건)
- ▶ 2단계 (순차) T2 시작 — 안내를 보일지 lib 한 곳에서 정하고 표 행·상세 뷰에 넘긴다.
- ✔ T2 완료 — `lib/workspaceStatus.ts`(`isIdleStopped`), `lib/workspaceDetail.ts`·`hooks/useWorkspaceTable.ts`(`idleStopped`), `types/workspace.ts`(행·뷰 필드). 테스트: 표시 상태별 `isIdleStopped`, 상세 뷰. `WorkspaceTable.test.tsx` fixture에 `idleStopped: false`. 확인 명령 통과(테스트 1261개).
- ■ 2단계 완료 — 다음: 3단계 T3 (화면·문서)
- ▶ 3단계 (순차) T3 시작 — 목록 이름 칸과 상세 머리 아래에 안내를 그리고 로컬 k3d에서 확인한다.
- ✔ T3 완료 — `components/WorkspaceTable.tsx`·`.module.css`, `pages/WorkspaceDetailPage.tsx`·`.module.css`, 테스트(`WorkspaceTable`·`WorkspaceListPage`·`WorkspaceDetailPage`), 문서. `deploy/install.sh local`로 띄운 k3d에 workspace 셋(유휴 중지는 CR에 desiredState `Stopped`와 annotation = 다음 generation을 한 patch로)을 만들어 브라우저(Playwright, 1280px·360px)로 확인: `idle-lab`만 안내, `user-lab`·`run-lab`은 없음, 상세의 시작을 누르면 다음 폴링에 안내가 사라지고 API는 null. 브라우저 콘솔 에러·경고 없음. 확인 명령 통과(테스트 1266개), build·preview.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수(lib는 보일지만, 문구는 화면 쪽 상수. 새 에러 없음)
- [x] 로컬 k3d 브라우저에서 유휴 중지 안내(목록·상세), 유저 중지·실행 중에 없음, 다시 시작하면 사라짐
- [x] `npm run typecheck`·`npm test`·`npm run build` 통과
- [x] `npm run preview` 빌드 결과(응답 200), 360px·데스크톱 레이아웃(k3d 배포본 스크린샷), 브라우저 콘솔 에러 없음, `web-design-guidelines` 점검(지적 없음. 보조 글자색 `--color-text-sub`는 흰 배경·`--color-bg-soft` 위 모두 본문 대비 4.5:1 이상)
- [x] 이번 변경으로 틀려진 문서를 고침(`docs/getting-started.md` 화면 표, `console/CLAUDE.md`, 026·027 SPEC 행, `docs/roadmap.md`, `docs/design-notes.md` 35.5와 한눈에 보기)
- [x] task.md 체크리스트 모두 완료

## 메모

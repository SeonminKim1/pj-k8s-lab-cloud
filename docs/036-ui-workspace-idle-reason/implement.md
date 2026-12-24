# IMPLEMENT: ui-workspace-idle-reason

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 응답의 `stop_reason`을 `Workspace.stopReason`으로 받는다.
- ✔ T1 완료 — `types/workspace.ts`(`StopReason`, `stopReason`), `data/workspaceRepository.ts`(모르는 값 → null), 콘솔 예시 목록에 `idle` 항목(`idleStoppedWorkspaceResponseExample`), 기존 테스트 fixture 14개 파일에 `stopReason: null`. 확인 명령 통과(테스트 1249개).
- ■ 1단계 완료 — 다음: 2단계 T2 (표시 조건)
- ▶ 2단계 (순차) T2 시작 — 안내를 보일지 lib 한 곳에서 정하고 표 행·상세 뷰에 넘긴다.
- ✔ T2 완료 — `lib/workspaceStatus.ts`(`isIdleStopped`), `lib/workspaceDetail.ts`·`hooks/useWorkspaceTable.ts`(`idleStopped`), `types/workspace.ts`(행·뷰 필드). 테스트: 표시 상태별 `isIdleStopped`, 상세 뷰. `WorkspaceTable.test.tsx` fixture에 `idleStopped: false`. 확인 명령 통과(테스트 1261개).

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] 로컬 k3d 브라우저에서 유휴 중지 안내(목록·상세), 유저 중지·실행 중에 없음, 다시 시작하면 사라짐
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview` 빌드 결과, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러 없음, `web-design-guidelines` 점검
- [ ] 이번 변경으로 틀려진 문서를 고침
- [ ] task.md 체크리스트 모두 완료

## 메모

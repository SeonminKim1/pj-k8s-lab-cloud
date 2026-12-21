# IMPLEMENT: ui-workspace-create

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 다른 작업이 쓸 크기 목록 타입과 생성 에러 항목을 먼저 정한다.
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceSizeOption`, `WorkspaceSizeList`), `errors/AppError.ts`(서버 code 5개를 `ErrorCode`·`SERVER_ERRORS`에, 콘솔 전용 `WORKSPACE_NAME_REQUIRED`), `AppError.test.ts`(새 서버 code 매핑, `workspace_limit_exceeded`를 "모르는 code"에서 뺌, 콘솔 전용 code는 매핑 안 됨). 테스트 409개 통과. 리뷰: 지적 없음.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙(Page → Hook → Lib / Data)·`ErrorCode` 에러 표현 준수
- [ ] spec의 정상·에러 케이스를 `npm run dev` 브라우저에서 확인
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] README 화면 표, `console/CLAUDE.md` 고유 모듈, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- 없음

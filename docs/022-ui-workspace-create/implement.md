# IMPLEMENT: ui-workspace-create

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 다른 작업이 쓸 크기 목록 타입과 생성 에러 항목을 먼저 정한다.
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceSizeOption`, `WorkspaceSizeList`), `errors/AppError.ts`(서버 code 5개를 `ErrorCode`·`SERVER_ERRORS`에, 콘솔 전용 `WORKSPACE_NAME_REQUIRED`), `AppError.test.ts`(새 서버 code 매핑, `workspace_limit_exceeded`를 "모르는 code"에서 뺌, 콘솔 전용 code는 매핑 안 됨). 테스트 409개 통과. 리뷰: 지적 없음.
- ■ 1단계 완료 — 다음: 2단계 T2, T3 (API 호출, 순수 로직)
- ▶ 2단계 (병렬) T2 시작 — 크기 목록·생성 API 호출과 응답 좁히기.
- ✔ T2 완료 — `workspaceRepository.ts`에 `listWorkspaceSizes`(0 이상 정수만, 빈 `items`·`default_size`가 `items`에 없음 → `UNKNOWN_ERROR`, 모르는 크기 이름은 그대로)와 `createWorkspace`(`type: 'notebook'` 고정, `readBody: false`, 이름은 고치지 않음). 테스트 16개 추가. 리뷰 반영: 0 경계 테스트. 중복 `size`는 서버 enum이 막으므로 검사하지 않는다.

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

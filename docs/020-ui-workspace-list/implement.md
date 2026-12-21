# IMPLEMENT: ui-workspace-list

## 진행 기록
- ▶ 1단계 T1 시작 — workspace 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/workspace.ts`, `errors/AppError.ts`(서버 code 1개, 콘솔 전용 3개), `errors/AppError.test.ts`. 확인 명령 통과(전체 204개). 리뷰: 고칠 것 없음. 버튼 상태 유니온을 `ActionAvailability` 타입으로 두었다(아래 "PLAN과 달라진 점").
- ▶ T2 시작 — workspace API 다섯 개와 응답 좁히기.
- ✔ T2 완료 — `data/workspaceRepository.ts`, `data/workspaceRepository.test.ts`. 확인 명령 통과. 리뷰 반영: 이름·토큰을 받는 네 함수를 객체 인자로 바꿈(둘 다 문자열이라 순서가 바뀌면 JWT가 경로에 실린다), 상세 `token`이 빈 문자열이면 `UNKNOWN_ERROR`.

## spec과 달라진 점
- 없음

## PLAN과 달라진 점
| 항목 | PLAN | 구현 |
|---|---|---|
| 단일 workspace 요청 인자 | `getWorkspace(name, token, signal)` 등 위치 인자 | `getWorkspace({ name, token, signal })`(`WorkspaceRequest`). 스택 규칙(인자 3개 이상은 객체). `listWorkspaces(token, signal)`는 그대로 |
| 상세 `token` 빈 문자열 | 다루지 않음 | `UNKNOWN_ERROR`(`login`의 빈 `access_token`과 같은 기준) |
| repository 테스트 방식 | 가짜 `fetch` | `requestJson`을 `vi.mock`(`authRepository.test.ts`와 같다). fetch·상태 코드는 `apiClient.test.ts`가 맡고, `readBody: false`를 호출 인자로 바로 확인한다 |
| 버튼 상태 타입 | `availableActions`의 반환에 `'hidden' \| 'disabled' \| 'enabled'`를 직접 적음 | `types/workspace.ts`의 `ActionAvailability`. lib·component가 함께 쓴다 |

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙·에러 표현(`ErrorCode`) 준수
- [ ] SPEC의 화면 상태·사용자 동작·에러 케이스를 브라우저에서 확인(T8)
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview`, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] README 화면 표, `console/CLAUDE.md` 고유 모듈, design-notes, roadmap 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모

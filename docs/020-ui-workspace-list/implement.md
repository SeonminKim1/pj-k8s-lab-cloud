# IMPLEMENT: ui-workspace-list

## 진행 기록
- ▶ 1단계 T1 시작 — workspace 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/workspace.ts`, `errors/AppError.ts`(서버 code 1개, 콘솔 전용 3개), `errors/AppError.test.ts`. 확인 명령 통과(전체 204개). 리뷰: 고칠 것 없음. 버튼 상태 유니온을 `ActionAvailability` 타입으로 두었다(아래 "PLAN과 달라진 점").

## spec과 달라진 점
- 없음

## PLAN과 달라진 점
| 항목 | PLAN | 구현 |
|---|---|---|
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

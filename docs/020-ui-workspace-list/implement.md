# IMPLEMENT: ui-workspace-list

## 진행 기록
- ▶ 1단계 T1 시작 — workspace 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/workspace.ts`, `errors/AppError.ts`(서버 code 1개, 콘솔 전용 3개), `errors/AppError.test.ts`. 확인 명령 통과(전체 204개). 리뷰: 고칠 것 없음. 버튼 상태 유니온을 `ActionAvailability` 타입으로 두었다(아래 "PLAN과 달라진 점").
- ▶ T2 시작 — workspace API 다섯 개와 응답 좁히기.
- ✔ T2 완료 — `data/workspaceRepository.ts`, `data/workspaceRepository.test.ts`. 확인 명령 통과. 리뷰 반영: 이름·토큰을 받는 네 함수를 객체 인자로 바꿈(둘 다 문자열이라 순서가 바뀌면 JWT가 경로에 실린다), 상세 `token`이 빈 문자열이면 `UNKNOWN_ERROR`.
- ▶ T3 시작 — 표시 상태·버튼·실패 사유·폴링 주기, 노트북 URL, 시각 표시, 목록 reducer.
- ✔ T3 완료 — `lib/workspaceStatus.ts`, `lib/notebookUrl.ts`, `lib/dateFormat.ts`, `lib/workspaceListReducer.ts`와 테스트. 확인 명령 통과(전체 316개). 리뷰: 고칠 것 없음. spec에 없던 결정 네 개를 spec에 적었다(아래 "spec과 달라진 점").
- ▶ T4 시작 — 목록 불러오기·폴링·탭 숨김·401·정리.
- ✔ T4 완료 — `hooks/usePageVisible.ts`, `hooks/useWorkspaceList.ts`(목록·폴링 부분), `hooks/useWorkspaceList.test.ts`. 확인 명령 통과(전체 334개). 리뷰: 고칠 것 없음. `renderHook`의 wrapper에 `<StrictMode>`를 넣으면 effect가 두 번 돌지 않아, StrictMode 테스트는 `reactStrictMode: true` 옵션을 쓴다(직접 확인).
- ▶ T5 시작 — 공통 머리글, 카드·배지·알림 컴포넌트, 레이아웃 page.
- ✔ T5 완료 — `components/AppHeader`·`WorkspaceCard`·`StatusBadge`·`NoticeBar`(+CSS Module), `pages/ConsoleLayoutPage`, 테스트 `ConsoleLayoutPage.test.tsx`·`NoticeBar.test.tsx`. 확인 명령 통과(전체 341개). 리뷰: 고칠 것 없음. 권고 반영: `NoticeBar`의 `role="status"` 영역은 항상 그리고 내용만 바꾼다(새로 붙인 live region은 화면 읽기 도구가 읽지 않는 일이 많다), 닫기 버튼은 영역 밖. 카드는 `aria-labelledby`로 h2를 가리킨다(이름 중복 읽기 방지).
- ▶ T6 시작 — 중지·시작·삭제·열기, 알림 닫기.
- ✔ T6 완료 — `hooks/useWorkspaceList.ts`(동작·열기·정리), 테스트 추가(전체 372개). 확인 명령 통과. 리뷰: 고칠 것 없음. 권고 반영: 동작 중 예상 못 한 예외도 `UNKNOWN_ERROR` 알림으로 보인다(삼키지 않음, 에러 내용은 싣지 않음), 열기 직후 세션이 사라진 경로 테스트 추가.
- ▶ T7 시작 — 목록 page(화면 상태별 그리기, 카드 연결).
- ✔ T7 완료 — `pages/WorkspaceListPage.tsx`·`.module.css`·`.test.tsx`, `lib/workspaceStatus.ts`에 `failureTextOf`. 확인 명령 통과(전체 392개). 리뷰: 고칠 것 없음. 권고 반영: "다시 시도"를 누르면 초점을 h1(`tabIndex=-1`)로 옮긴다, 목록 쪽 버튼 `aria-label`은 "목록 다시 시도"(머리글과 구분), "실패일 때만 사유" 판단을 lib(`failureTextOf`)로 옮겼다. 카드가 삭제돼 사라질 때 초점이 body로 가는 것은 받아들인다(T8 키보드 확인에서 본다).

## spec과 달라진 점
spec이 정하지 않은 경우를 구현하며 정해 `spec.md`에 더했다.
- "알 수 없음"은 표시 상태 표의 1행보다 먼저 본다(`deleting` + 모르는 원하는 상태도 "알 수 없음", 폴링 30초).
- 원하는 상태를 모르면 중지·시작은 숨기고 열기·삭제는 끈다.
- 열기 결과 표의 행이 겹치면 상태 → `token` → `url` 순서. 둘 다 null이면 준비 중.
- `url`이 `/`로 끝나지 않으면 붙여서 연다.

## PLAN과 달라진 점
| 항목 | PLAN | 구현 |
|---|---|---|
| 단일 workspace 요청 인자 | `getWorkspace(name, token, signal)` 등 위치 인자 | `getWorkspace({ name, token, signal })`(`WorkspaceRequest`). 스택 규칙(인자 3개 이상은 객체). `listWorkspaces(token, signal)`는 그대로 |
| 상세 `token` 빈 문자열 | 다루지 않음 | `UNKNOWN_ERROR`(`login`의 빈 `access_token`과 같은 기준) |
| repository 테스트 방식 | 가짜 `fetch` | `requestJson`을 `vi.mock`(`authRepository.test.ts`와 같다). fetch·상태 코드는 `apiClient.test.ts`가 맡고, `readBody: false`를 호출 인자로 바로 확인한다 |
| reducer `loadFailed` | 처음 불러오기 실패 | 이미 `ready`면 갱신 실패로 처리(처음 실패 화면으로 돌아가지 않음을 reducer에서도 지킨다) |
| 탭 보임 구독 | `visibilitychange` 구독·해제 | `useSyncExternalStore`(구독·해제를 React가 맡는다) |
| 타이머가 부르는 refresh | `refresh`(useCallback) | `refreshRef`. 타이머 콜백이 `refresh`를 직접 참조하면 oxlint `react(immutability)` 경고 |
| `authFailureRef` 갱신 | 렌더마다 | `handleAuthFailure`가 바뀔 때 effect에서(렌더 중 ref 쓰기를 피한다). 다른 effect보다 먼저 선언 |
| 다시 보일 때 부르는 조건 | `ready`일 때 | `hasLoadedRef`(같은 뜻, 응답 콜백과 같은 기준) |
| 머리글 "다시 시도" | 버튼 이름 "다시 시도" | 보이는 글자는 "다시 시도", `aria-label`은 "내 정보 다시 시도"(목록 실패의 "다시 시도"와 한 화면에 함께 나올 수 있다) |
| `NoticeBar` | 알림이 있을 때 그린다 | 항상 그리고 `message: string \| null`. page는 조건부로 붙이지 않는다 |
| 컴포넌트 테스트 | `ConsoleLayoutPage.test.tsx`만 | `NoticeBar.test.tsx` 추가(영역 유지·닫기 버튼 위치) |
| 목록 제목 | 없음 | h1 "내 workspace"(`tabIndex=-1`, 다시 시도 뒤 초점 자리) |
| 실패 사유 판단 | page에서 `failureMessage` | `lib/workspaceStatus.ts`의 `failureTextOf(ws)`(표시 상태가 실패일 때만) |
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
- **처리 중은 성공 직후 풀린다**(PLAN대로): 동작이 성공하면 목록을 다시 부르고 바로 처리 중을 푼다. 새 목록이 오기 전(요청 한 번) 옛 상태로 버튼이 켜질 수 있다. 중지·시작은 서버가 멱등이고, 삭제를 다시 누르면 확인 창 뒤 404 알림, 중지 직후 열기는 "접속 준비 중" 안내로 끝난다. 해가 없어 받아들인다.
- **state를 유지한 채 effect만 다시 도는 재마운트는 지원하지 않는다**(Fast Refresh, 나중의 `<Activity>`): cleanup은 `busyRef`만 비우고 reducer의 `busy`는 두므로, 취소된 동작의 버튼이 꺼진 채 남을 수 있다. 지금은 개발 중에만 생긴다. `<Activity>`를 도입하면 cleanup에서 busy를 비우는 액션을 더한다.

# IMPLEMENT: ui-workspace-create

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 다른 작업이 쓸 크기 목록 타입과 생성 에러 항목을 먼저 정한다.
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceSizeOption`, `WorkspaceSizeList`), `errors/AppError.ts`(서버 code 5개를 `ErrorCode`·`SERVER_ERRORS`에, 콘솔 전용 `WORKSPACE_NAME_REQUIRED`), `AppError.test.ts`(새 서버 code 매핑, `workspace_limit_exceeded`를 "모르는 code"에서 뺌, 콘솔 전용 code는 매핑 안 됨). 테스트 409개 통과. 리뷰: 지적 없음.
- ■ 1단계 완료 — 다음: 2단계 T2, T3 (API 호출, 순수 로직)
- ▶ 2단계 (병렬) T2 시작 — 크기 목록·생성 API 호출과 응답 좁히기.
- ✔ T2 완료 — `workspaceRepository.ts`에 `listWorkspaceSizes`(0 이상 정수만, 빈 `items`·`default_size`가 `items`에 없음 → `UNKNOWN_ERROR`, 모르는 크기 이름은 그대로)와 `createWorkspace`(`type: 'notebook'` 고정, `readBody: false`, 이름은 고치지 않음). 테스트 16개 추가. 리뷰 반영: 0 경계 테스트. 중복 `size`는 서버 enum이 막으므로 검사하지 않는다.
- ▶ 2단계 (병렬) T3 시작 — 크기 표시 형식과 대화상자 reducer.
- ✔ T3 완료 — `lib/workspaceSizeFormat.ts`(vCPU, GiB·MiB 반올림, `Intl.NumberFormat('ko-KR')` 쉼표), `lib/workspaceCreateReducer.ts`(크기 상태 구분 합, `findNameError`, `isNameError`, `alertOf`, `canSubmit`). 테스트 53개 추가. 리뷰 반영: 처음 `focusNameSeq`를 1로 두어 "열면 이름 칸 초점"을 reducer 요청으로 통일, 1 GiB 바로 아래가 "1024 MiB"인 것을 테스트로 고정(서버 값은 MiB·GiB 정수라 받아들임).
- ■ 2단계 완료 — 다음: 3단계 T4, T5 (흐름 hook, components)
- ▶ 3단계 (병렬) T4 시작 — 대화상자 흐름 hook과 목록 `reload`.
- ✔ T4 완료 — `hooks/useWorkspaceCreate.ts`(크기 불러오기·다시 시도, 제출, 세션 없음·401, 201이면 처리 중을 먼저 풀고 `onCreated`, 결과 모름이면 `onResultUnknown`, 처리 중 언마운트면 abort와 `onResultUnknown`, 이름 칸 초점 effect. 제출 때 읽을 최신 상태는 같은 reducer로 맞춘 `latestRef`), `useWorkspaceList.ts`에 `reload`(처음 불러오기 전에는 무시), `lib/workspaceCreateReducer.ts`에 `isResultUnknown`(PLAN에는 hook에 두었던 판단을 순수 함수로 뺌). 테스트 38개 추가(515개 통과). 리뷰 반영: 결과 모름 실패 뒤 닫기의 콜백 한 번 테스트, 의미 없는 단언 제거, "닫으면 언마운트" 전제를 주석으로. 우리가 취소하지 않은 AbortError는 `useAuthForm`과 달리 결과 모름(`UNKNOWN_ERROR`)으로 본다(만들기는 서버가 처리했을 수 있다).
- ▶ 3단계 (병렬) T5 시작 — 대화상자 표시 component, 기존 입력·버튼·알림 확장, 테스트용 `<dialog>` 대체.
- ✔ T5 완료 — `components/WorkspaceCreateDialog.tsx`·`.module.css`(마운트 때 `open`이 아니면 `showModal`, `cancel`은 `preventDefault` 뒤 `onClose`, `close`도 `onClose`, 알림 영역은 항상 그림, 라디오는 제어 + `aria-disabled`), `TextField`(`text`, `autoCapitalize`·`autoCorrect`·`spellCheck`), `SubmitButton`(`locked`), `NoticeBar`(`tone`, PLAN에 없던 작은 확장: 대화상자 에러를 붉게), `test/setup.ts`(jsdom용 `showModal`·`close` 대체). 테스트 파일은 없고 T6 page 테스트에서 검증한다. 리뷰 반영: 라디오 이름의 span 사이 공백(붙어 읽혔다), 기본 `dialog:modal` `max-width`가 360px 폭을 좁혀 `max-width: none`, SPEC의 "다시 시도" 문구를 "크기 다시 시도"로 맞춤.
- ■ 3단계 완료 — 다음: 4단계 T6 (page 연결)
- ▶ 4단계 (순차) T6 시작 — 대화상자 page와 목록 화면 연결.
- ✔ T6 완료 — `pages/WorkspaceCreatePage.tsx`(hook 하나 → 대화상자), `pages/WorkspaceListPage.tsx`·`.module.css`(제목 옆 만들기 버튼은 `load === 'ready'`일 때만, `creating` 상태로 마운트, true → false일 때만 만들기 버튼 초점, `onCreated` → 닫고 `reload`, `onResultUnknown` → `reload`, 빈 목록 새 문구). 테스트 `WorkspaceCreatePage.test.tsx`(hook mock, 21개), `WorkspaceListPage.test.tsx`(대화상자 page mock, 9개 추가), `App.test.tsx`(새 문구, repository mock). 545개 통과. 리뷰 반영: 가짜 page의 렌더 중 바깥 변수 대입이 lint 경고라 `mock.lastCall`로 props를 읽게 고침.

## spec과 달라진 점
- 크기 불러오기 실패의 버튼 문구를 "크기 다시 시도"로 정했다(spec도 고침). 목록 화면의 "다시 시도"와 구분된다.

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙(Page → Hook → Lib / Data)·`ErrorCode` 에러 표현 준수
- [ ] spec의 정상·에러 케이스를 `npm run dev` 브라우저에서 확인
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] README 화면 표, `console/CLAUDE.md` 고유 모듈, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- PLAN 테스트 표의 `WorkspaceCreatePage.test.tsx` 행 중 "처음 선택 `default_size`", "열면 이름 칸 초점", "이름 칸 에러 때 초점"은 hook 테스트(`useWorkspaceCreate.test.ts`)가 확인한다. page 테스트는 hook을 mock하므로 `nameRef`가 이름 칸에 붙는지만 본다. 실제 hook과 component를 함께 놓은 초점 순서(자식 `showModal` effect가 먼저)는 T7 브라우저에서 확인한다.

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
- ■ 4단계 완료 — 다음: 5단계 T7 (브라우저 확인)
- ▶ 5단계 (순차) T7 시작 — 실제 백엔드·operator·k3d에서 대화상자 확인.
- ✔ T7 완료 — 아래 "브라우저 확인". 39/39 통과, preview 확인. 코드 변경 없음.
- ■ 5단계 완료 — 다음: 6단계 T8 (문서)
- ▶ 6단계 (순차) T8 시작 — README·`console/CLAUDE.md`·design-notes·roadmap·완료 체크리스트.
- ✔ T8 완료 — `README.md` 화면 표(만들기 대화상자 행), `console/CLAUDE.md` 고유 모듈(`workspaceRepository`·`useWorkspaceList`·`NoticeBar` 행 갱신, `WorkspaceCreatePage`·`useWorkspaceCreate` 행과 `test/setup.ts` 행 추가), `docs/design-notes.md` 23절(23.1 처리 중 닫기와 결과 모름, 23.2 모달 초점)과 "한눈에 보기" 2줄, `docs/roadmap.md`(체크, 현재 상태 24/25, 다음 `ui-usage`), `task.md` 체크. 리뷰 반영: 고유 모듈의 크기 목록 거절 조건을 코드대로, "한눈에 보기" 두 줄의 부정확한 표현(cleanup이 맡는 범위, 39개가 가리키는 대상), 23.1에서 주제가 다른 이름 판정 문장 제거, 이름 안내 문구의 파일 경로 추가.

## 브라우저 확인 (2026-12-22)
헤드리스 Chromium(playwright-core, ui-workspace-list와 같은 방식)으로 `npm run dev`와 실제 백엔드·operator·k3d(로컬 PostgreSQL)를 확인했다. 스크립트와 로그·스크린숏은 저장소 밖(`/tmp/k8slab-browser/create.mjs`, `create-run2.log`, `create-*.png`)에 두었다. 첫 실행의 실패 2건은 스크립트 문제였다: 생성 요청을 서버에 보내기 전에 늦춰서 페이지가 취소하면 요청이 아예 가지 않았고(서버에 먼저 보내고 응답만 늦추게 고침), Playwright가 `aria-disabled` 버튼을 누르기를 기다렸다(`force`로 고침).

| 확인 | 결과 |
|---|---|
| 빈 목록 | 새 문구와 제목 옆 만들기 버튼 |
| 열기 | `:modal`로 열리고 초점이 이름 칸(닫기 버튼이 아님). 실제 hook과 component를 함께 놓은 effect 순서가 맞다 |
| 크기 선택지 | API 응답 순서·사양·가격과 같다(small·medium·large, 시간당 100·200·400원), 처음 선택 `small`(`default_size`), 과금 안내 |
| 닫기 | 바깥 클릭은 닫지 않음, Esc·취소로 닫힘, 닫힌 뒤 초점이 만들기 버튼, 다시 열면 빈 이름 |
| 빈 이름·잘못된 이름 | 공백뿐이면 요청 없이 이름 칸 "이름을 입력해 주세요.", `Lab1`은 서버 `workspace_invalid_name`이 이름 칸에. 둘 다 이름 칸 초점, 입력 유지, 이름을 고치면 에러가 지워짐 |
| 만들기 | medium으로 201 → 대화상자 닫힘 → 목록에 바로 보임 → 준비 중 → 실행 중 → 열기 켜짐 |
| 중복·정리 중 이름 | 같은 이름은 이름 칸 "같은 이름의 workspace가 이미 있어요.", API로 지운 직후 같은 이름은 이름 칸 정리 중 문구. 둘 다 이름 칸 초점 |
| 처리 중 닫기 | 응답을 5초 늦춘 채 "만드는 중…"·이름 `readonly`·버튼 잠금을 보고 Esc로 닫음 → 서버가 이미 만든 항목이 바로 목록에 보임 |
| 크기 불러오기 실패 | 502로 막으면 알림 영역에 네트워크 문구, "크기 다시 시도", 만들기 잠금(눌러도 그대로). 다시 시도하면 선택지가 보이고 알림이 지워지며 이름은 남음 |
| 키보드만 | 만들기 버튼 Enter → 이름 칸 초점 → 입력 → Tab으로 라디오 → 화살표로 고름 → 라디오에서 Enter로 만들어짐 |
| 360px·데스크톱 | 360px에서 대화상자 폭 328px(화면 폭 - 32px), 가로 스크롤 없음, 선택지가 세로로 쌓임. 데스크톱 폭 480px. 스크린숏으로 확인 |
| 브라우저 콘솔 | 앱 에러·경고 없음. 일부러 낸 400·502 리소스 로그만 남는다 |
| `npm run preview` | 빌드 결과에서 로그인 → 목록 → 대화상자(선택지 3개) → Esc, 콘솔 이슈 0 |

확인하지 못한 것:
- **Safari**: 이 환경에는 Chromium만 있다. Safari의 초점 복귀 문제를 피하려고 초점을 직접 옮겼으므로(SPEC) 같은 코드 경로지만, 실제 Safari 확인은 하지 못했다.
- **`tenant_not_ready`**: 가입 직후에도 첫 만들기 전에 `Tenant`가 이미 `Ready`였다. 대화상자 알림 위치와 입력 유지는 hook·page 테스트로 대신 확인한다.
- **`workspace_limit_exceeded`**: 10개를 실제로 띄우는 부담이 커서 hook·page 테스트로 대신 확인한다(TASK에 적은 대로).

## spec과 달라진 점
- 크기 불러오기 실패의 버튼 문구를 "크기 다시 시도"로 정했다(spec도 고침). 목록 화면의 "다시 시도"와 구분된다.

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과(종료 코드로 확인)
- [x] 레이어 규칙(Page → Hook → Lib / Data)·`ErrorCode` 에러 표현 준수. 대화상자는 열 때만 마운트하는 별도 page(hook 하나)
- [x] spec의 정상·에러 케이스를 `npm run dev` 브라우저에서 확인(T7, 39/39). 예외: `tenant_not_ready`·`workspace_limit_exceeded`는 테스트로 대신, Safari는 미확인
- [x] `npm run typecheck`, `npm test`(545개), `npm run build` 통과
- [x] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [x] README 화면 표, `console/CLAUDE.md` 고유 모듈, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- PLAN 테스트 표의 `WorkspaceCreatePage.test.tsx` 행 중 "처음 선택 `default_size`", "열면 이름 칸 초점", "이름 칸 에러 때 초점"은 hook 테스트(`useWorkspaceCreate.test.ts`)가 확인한다. page 테스트는 hook을 mock하므로 `nameRef`가 이름 칸에 붙는지만 본다. 실제 hook과 component를 함께 놓은 초점 순서(자식 `showModal` effect가 먼저)는 T7 브라우저에서 확인한다.

## 코드 리뷰 반영 (2026-12-22)
`/code-review` 6건 중 4건을 반영했다. 검사: lint·format·typecheck·build 통과, 테스트 552개 통과.

| 지적 | 처리 |
|---|---|
| 만들기의 `invalid_parameter`가 "알 수 없는 오류" + 목록 다시 읽기가 됨 | 공통 `ErrorCode.INVALID_PARAMETER` 추가. 결과를 아는 실패라 목록을 다시 읽지 않는다. SPEC 에러 표·019 SPEC 메모 수정 |
| 이름 끝 공백이 형식 에러가 됨 | 보낼 때 앞뒤 공백을 지운다(SPEC 이름 행 수정) |
| `formatBytes`가 1 GiB 바로 아래를 "1024 MiB"로 보임 | MiB로 반올림한 값으로 단위를 고른다 |
| 크기 목록의 같은 `size` 중복 | `UNKNOWN_ERROR`로 거절(SPEC 에러 표) |
| 401 뒤 처리 중 상태가 남음 | 고치지 않음. `useAuthFailure`가 바로 이동해 대화상자가 언마운트된다 |
| page가 다른 page를 그림(레이어 규칙) | 고치지 않음. PLAN에서 정한 구조다(design-notes 23.1) |


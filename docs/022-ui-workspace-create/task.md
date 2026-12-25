# TASK: ui-workspace-create

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (병렬) T4, T5
4. (순차) T6
5. (순차) T7
6. (순차) T8

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- 구현 브랜치는 크기 목록 API(PR #28)가 머지된 `main`에서 딴다. 브라우저 확인(T7)은 그 API가 있어야 한다.

## 작업
- [x] T1 [ui-workspace-create] types·에러 항목: `types/workspace.ts`(`WorkspaceSizeOption`, `WorkspaceSizeList`), `errors/AppError.ts`에 서버 code 5개(`ErrorCode`와 `SERVER_ERRORS`), 콘솔 전용 `WORKSPACE_NAME_REQUIRED`. 문구는 SPEC "에러 케이스". 테스트 `errors/AppError.test.ts`(새 서버 code 매핑, `invalid_parameter`와 콘솔 전용 `workspace_name_required` → `UNKNOWN_ERROR`) — 선행: 없음
- [x] T2 [ui-workspace-create] data 접근: `workspaceRepository.ts`에 `listWorkspaceSizes`(응답 좁히기: 정수 아님·음수·빈 `items`·`default_size`가 `items`에 없음 → `UNKNOWN_ERROR`), `createWorkspace`(body `{name, type: 'notebook', size}`, `readBody: false`). 테스트 `data/workspaceRepository.test.ts`의 해당 행 — 선행: T1
- [x] T3 [ui-workspace-create] lib 순수 로직: `workspaceSizeFormat.ts`(CPU, 바이트, 가격), `workspaceCreateReducer.ts`(크기 상태 구분 합, 입력, 이름 칸·대화상자 에러, 처리 중 무시, `findNameError`, `isNameError`). 테스트 PLAN "테스트" 표의 lib 행 두 개 — 선행: T1
- [x] T4 [ui-workspace-create] 흐름 hook: `useWorkspaceCreate.ts`(크기 불러오기·다시 시도, 제출, 세션 없음·401, `onCreated`·`onResultUnknown`, 201이면 처리 중을 먼저 풀기, 언마운트 abort와 처리 중일 때만 `onResultUnknown`, 이름 칸 초점 요청), `useWorkspaceList.ts`에 `reload`. 테스트 `hooks/useWorkspaceCreate.test.ts` 전체와 `hooks/useWorkspaceList.test.ts`의 `reload` 행 — 선행: T2, T3
- [x] T5 [ui-workspace-create] components: `TextField.tsx`(`text` 타입, `autoCapitalize`·`autoCorrect`·`spellCheck`), `SubmitButton.tsx`(`locked`), `WorkspaceCreateDialog.tsx`·`.module.css`(`<dialog>` 열기·`cancel`·`close` 처리, 알림 영역, 이름 칸, 크기 라디오와 사양·가격 문구, 과금 안내, 버튼). `src/test/setup.ts`에 `showModal`·`close` 최소 대체(이미 `open`이면 `InvalidStateError`). 이 작업에는 테스트 파일이 없고, 대화상자 동작은 T6의 page 테스트에서 검증한다(020 T5와 같은 방식) — 선행: T3
- [x] T6 [ui-workspace-create] page 연결: `pages/WorkspaceCreatePage.tsx`(hook → 대화상자), `pages/WorkspaceListPage.tsx`·`.module.css`(만들기 버튼, `creating` 상태, 닫힌 뒤 초점, `onCreated` → 닫고 `reload`, `onResultUnknown` → `reload`, 빈 목록 문구). 테스트 `pages/WorkspaceCreatePage.test.tsx`(hook을 `vi.mock`), `pages/WorkspaceListPage.test.tsx`의 추가 행(`WorkspaceCreatePage`를 `vi.mock`해 `onCreated`·`onClose`를 직접 부른다)과 옛 빈 목록 문구 수정, `App.test.tsx`의 옛 빈 목록 문구 수정(`workspaceRepository` mock에 `listWorkspaceSizes`·`createWorkspace`도 넣는다) — 선행: T4, T5
- [x] T7 [ui-workspace-create] 브라우저 확인(`npm run dev` + 백엔드·operator·k3d): 크기 선택지·가격·과금 안내가 API 값과 같음, 만들기 → 대화상자 닫힘 → 준비 중 → 실행 중 → 열기, 잘못된 이름·중복·정리 중 이름(삭제 직후 같은 이름)·빈 이름, 백엔드를 끈 채 열기(크기 실패 → 다시 시도), 처리 중 닫기(Network 느리게) 뒤 목록에 나타남, 열 때 이름 칸·닫을 때 만들기 버튼 초점(Chrome·Safari), Esc·바깥 클릭, 360px·키보드만으로 조작, 콘솔 에러 없음, `npm run preview`. 한도 초과·`Tenant` 준비 중은 재현이 번거로우면 hook·page 테스트로 갈음하고 그 사실을 남긴다. 결과는 `implement.md` — 선행: T6
- [x] T8 [ui-workspace-create] 문서: `README.md` 화면 표, `console/CLAUDE.md` 고유 모듈(PLAN "문서" 행), `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md`(체크, 현재 상태, 다음 `ui-usage`), `implement.md` 완료 체크리스트 — 선행: T7

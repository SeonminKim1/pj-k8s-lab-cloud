# PLAN: api-workspace-idle-reason

## 변경 파일
경로는 `backend/` 기준이다(콘솔은 따로 적는다).

### `src/schemas/`
- `workspace_response.py`
  - 응답 enum `StopReasonValue`(`IDLE = "idle"`, `USER = "user"`). CR에 없는 응답 전용 값이라 `WorkspacePhase`에서 만들지 않고 여기서 직접 적는다. 모듈 docstring의 "값을 여기에 다시 적지 않는다"에 이 예외를 적는다.
  - 순수 함수 `response_stop_reason(workspace) -> StopReasonValue | None`: SPEC "값 계산" 표를 위에서부터 옮긴다(정리 중 → None, Running → None, `workspace.idle_stopped` → `IDLE`, 그 밖 → `USER`). `response_status`와 같은 자리에 둔다.
  - `WorkspaceResponse.stop_reason: StopReasonValue | None`(description: 멈춘 이유, 원하는 상태가 `running`이면 null). `reason` 다음에 둔다. `from_workspace`에서 위 함수로 채운다. 상세 응답은 상속으로 따라온다.
  - 예시: `WORKSPACE_RESPONSE_EXAMPLE`에 `"stop_reason": None`. 목록 예시에 `idle`로 멈춘 항목 하나(이름 `stats-lab`, `desired_state: stopped`, `status: stopped`, `url` 있음)를 더한다. 목록은 최신순이므로 `created_at`은 앞 항목과 뒤 항목 사이로 둔다. 기존 `deleting` 항목은 `stop_reason: null`이다.

### `src/models/`, `src/repository/`, `src/services/`, `src/routers/`, `src/core/`
- 바꾸지 않는다. 판단은 034의 `Workspace.idle_stopped`를 쓰고, 서비스·라우터는 `WorkspaceResponse.from_workspace`를 이미 부른다.

### `tests/`
- `test_workspace_schemas.py`: `response_stop_reason`의 표 행마다(정리 중 → null(annotation이 generation과 같아도), Running, idle, annotation 없음·다름 → user), 상태와 상관없음(멈추는 중·`failed`). 숫자가 아닌 annotation은 모델 파싱 단계에서 None이 되므로 CR 원본 dict로 만든 `Workspace`로 확인한다.
- `test_workspace_router.py`: 목록·상세·생성·중지·시작 응답에 `stop_reason`이 실리는지, 이미 유휴로 멈춘 것(`put(idle_stopped_generation=generation)`)을 중지하면 `idle`인지. 가짜 저장소의 `set_desired_state`는 이미 실제 쿠버네티스처럼 같은 값이면 generation을 그대로 두고, 바뀌면 올린다(`tests/fakes.py`, 고치지 않는다).
- `tests/k8s/test_workspace_idle.py`: `test_idle_stop_then_restart_and_user_stop`에서 유휴 중지 뒤 목록 API가 `idle`, 다시 시작하면 null, 유저 중지 뒤 `user`인지 본다. 유저 중지는 관리자 `_set_desired` 대신 서비스의 `stop_workspace`로 해 중지 응답(`user`)도 확인한다. 서비스 조립은 `test_workspace_notebook.py`의 `test_detail_api_opens_lab`처럼 `api_sa_client`·`tenant_name` fixture와 `build_workspace_repository`로 `WorkspaceService`를 만든다(API 서비스 계정 권한. 목록은 Secret을 읽지 않는다).

### 계약
- `backend/openapi.json`: `uv run python -m scripts.export_openapi`로 다시 만든다.
- `console/src/test/apiExamples.ts`: `workspaceResponseExample()`의 반환 타입과 값(null), `failedWorkspaceResponseExample()`의 반환 타입에 `stop_reason`을 더한다. 중지 응답 예시는 `stop_reason: 'user'`로 둔다(null이 아닌 값도 계약에 묶는다). 콘솔 코드(`workspaceRepository.ts`)는 이번에 읽지 않는다(`ui-workspace-idle-reason`).

### 문서
- `docs/getting-started.md`: API 표의 목록·중지 설명에 `stop_reason`(`idle`·`user`)을 한 마디 더한다.
- `backend/CLAUDE.md`: `workspace_response.py` 줄에 `stop_reason`(`response_stop_reason`, 정리 중이면 null, `Workspace.idle_stopped`만 쓴다)을 더하고, "enum 값을 따로 적지 않는다"에 CR에 없는 응답 전용 값(`StopReasonValue`)의 예외를 적는다. `workspace_models.py` 줄의 "후속 표시"를 이 기능으로 바꾼다.
- `docs/roadmap.md`: 이 항목을 [x]로, Tier 2 요약 줄(4 / 5)과 "다음" 줄을 고친다.
- `docs/design-notes.md`: 새 설계 고민이 없으면 034 항목에 "표시는 같은 판단을 쓴다" 한 줄만 더한다.

## 데이터 변경
- 없음(DB·CRD 변경 없음. annotation은 034에서 이미 있다).
- 참고한 DB 규칙 파일: 없음

## 외부 의존성
- 없음

## 리스크 / 확인할 것
- 콘솔 대조 검사기는 엄격하다. 응답 스키마에 필드가 늘면 콘솔 예시에도 넣어야 `npm test`가 통과한다(선택 필드 포함). 스냅샷과 콘솔 예시를 같은 작업에서 고친다.
- 기존 라우터 테스트가 `_RESPONSE_FIELDS = set(WORKSPACE_RESPONSE_EXAMPLE)`·`_without_none(...)`으로 비교하므로 예시를 바꾸면 그대로 따라온다. 목록 예시 항목이 늘어 깨지는 테스트가 있으면 예시가 아니라 테스트의 가정을 본다.

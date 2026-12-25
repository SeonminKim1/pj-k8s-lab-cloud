# TASK: api-workspace

경로는 `backend/` 기준이다(`docs/`·루트 문서는 루트).

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (순차) T4
4. (순차) T5
5. (순차) T6
6. (순차) T7

병렬 단계도 작업 확인을 받으며 하나씩 진행한다. 모든 작업은 끝날 때 `uv run ruff check .`, `uv run ruff format .`, `uv run pytest`가 통과해야 한다(클러스터 테스트가 있는 작업은 `-m k8s`도).

## 작업
- [x] T1 [api-workspace] job·MongoDB 제거 — 선행: 없음
  - 삭제: `routers/job_router.py`, `services/job_service.py`, `repository/job_repository.py`, `models/job_models.py`, `schemas/job_request.py`, `schemas/job_response.py`, `core/db/mongodb.py`, `k8s_names.py`의 job 이름 규칙
  - `core/dependencies.py`(job·MongoDB 조립), `main.py`(job 라우터, MongoDB lifespan)
  - `core/exception/my_exception.py`: `JOB_*` 삭제, `WORKSPACE_INVALID_NAME`(메시지 `WORKSPACE_NAME_RULE`, `JOB_NAME_RULE` import 제거)·`WORKSPACE_NOT_FOUND` 추가. `validation.py`의 `name` 코드, `error_response.py`의 `ERROR_404` example
  - `uv remove pymongo`, `pyproject.toml` 마커 설명
  - 테스트: job 테스트 8개 삭제. `fakes.py`, `integration/conftest.py`, `integration/test_main.py`, `test_main.py`, `test_dependencies.py`, `test_validation.py`, `test_k8s_names.py`에서 job·MongoDB 부분 정리
  - 확인: `git grep -il "mongo\|job" -- src tests`가 비고(옛 `.pyc`가 남아 일반 grep은 맞지 않는다), 단위·통합 테스트가 통과한다
- [x] T2 [api-workspace] 요청·응답 스키마와 상태 계산 — 선행: T1
  - `schemas/workspace_request.py`, `schemas/workspace_response.py`(`WorkspaceStatusValue`·`DesiredStateValue`, `response_status`, `WorkspaceResponse`, `WorkspaceListResponse`, example)
  - 테스트: `test_workspace_schemas.py`(상태 계산 표의 줄마다, enum 값이 phase·desiredState에서 나오는지, 요청 검증·필드 순서)
- [x] T3 [api-workspace] 저장소 `NamespaceTerminating`과 에러 항목 — 선행: T1
  - `repository/workspace_repository.py`: 403 `being terminated` → `NamespaceTerminating`
  - `core/exception/my_exception.py`: `WORKSPACE_LIMIT_EXCEEDED`, `WORKSPACE_NAME_DUPLICATED`, `WORKSPACE_NAME_DELETING`, `TENANT_NOT_READY`
  - 테스트: `test_workspace_repository.py`(변환), `tests/k8s/test_workspace_repository.py`(네임스페이스에 finalizer를 달고 지운 뒤 `create`)
- [x] T4 [api-workspace] workspace 서비스 + 테스트 — 선행: T2, T3
  - `services/workspace_service.py`: `create`, `list_workspaces`, `get_workspace`, `delete_workspace`
  - `tests/fakes.py`: `FakeWorkspaceRepository`, `FakeTenantRepository.get`
  - 테스트: `test_workspace_service.py`(SPEC 에러 표·예외 변환표의 줄마다, `Tenant` 분기, 404 규칙, 정렬·필터)
- [x] T5 [api-workspace] 라우터 연결과 HTTP 테스트 — 선행: T4
  - `routers/workspace_router.py`, `core/dependencies.py`(`build_workspace_repository`, `get_workspace_repository`, `get_workspace_service`), `main.py` 등록
  - 테스트: `test_workspace_router.py`(`api-job-*` 라우터 시나리오 이전: 401, 검증 코드, 검사 순서, 201·200·204, 404, OpenAPI), `test_dependencies.py`
  - 동작 확인: `/docs`에서 k3d와 operator를 띄우고 네 API를 직접 호출한다. workspace operator가 아직 없어 상태는 `pending`에 머물고, 삭제하면 CR이 곧바로 사라진다. `/redoc` example 확인
- [x] T6 [api-workspace] 클러스터 테스트 — 선행: T5
  - `tests/k8s/conftest.py`, `tests/k8s/test_operator_tenant.py`: Tenant fixture를 conftest로 올린다
  - `tests/k8s/test_workspace_api.py`: API 서비스 계정으로 한 바퀴, 11번째 한도 초과, 정리 중 이름, 목록 `deleting`, `Tenant` 없음 → 준비 중 → `Ready` 뒤 성공
- [x] T7 [api-workspace] 문서 갱신 — 선행: T6
  - `README.md`(API 표, MongoDB 안내 삭제), `backend/CLAUDE.md` 고유 모듈·테스트 예외, `docs/overview.md`, `docs/roadmap.md` 체크
  - `docs/design-notes.md` 설계 기록·"한눈에 보기"

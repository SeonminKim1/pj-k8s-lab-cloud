# TASK: component-idle-stop

## 실행 흐름
1. (병렬) T1, T3
2. (병렬) T2, T4, T6
3. (순차) T5
4. (순차) T7
5. (순차) T8
6. (순차) T9

- 새 `ErrorEnum`·라우터가 없어 스택 기본 순서의 에러·라우터 작업은 없다. 진입점은 operator의 반영(T7)이다.
- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `uv run ruff check .`·`uv run ruff format .`·`uv run pytest`가 통과해야 한다. 생성자를 바꾸는 작업은 그 생성자를 부르는 조립(`dependencies.py`·`operators/main.py`)도 함께 고친다.
- 위험한 작업(독립 리뷰): T4(유저가 통제하는 서버에 붙는 클라이언트, 보안), T5(유저 요청과 겹치는 spec 쓰기, 동시성).
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [ ] T1 [component-idle-stop] models·core 기반: `workspace_models.py`의 `IDLE_STOPPED_GENERATION_ANNOTATION`, `Workspace.resource_version`·`idle_stopped_generation`(정수 아니면 None)·`idle_stopped` 속성. `operator_settings.py`의 `idle_timeout_s`(`OPERATOR_IDLE_TIMEOUT_S`, 기본 1800, 양수)·`notebook_endpoint`(`OPERATOR_NOTEBOOK_ENDPOINT`, 빈 값 None, scheme·호스트 필수, 경로·쿼리·사용자 정보 금지). 둘 다 dataclass 기본값을 둔다. 모델의 새 필드도 기본값(`""`, None)을 둔다. `fakes.py`의 `FakeWorkspaceRepository.put`이 generation·resource_version·annotation을 받음. `pyproject.toml`에 `aiohttp` 명시(`uv add aiohttp`). 테스트: `test_workspace_models.py`, `test_operator_settings.py` — 선행: 없음
- [ ] T2 [component-idle-stop] repository: `workspace_repository.stop_idle`(resourceVersion 조건 merge patch, 409·404 → False), `fakes.py` 저장소 가짜의 `stop_idle`(resourceVersion이 다르면 False, 같으면 쓰고 generation·resourceVersion을 올림). 단위 테스트 `test_workspace_repository.py`(patch 본문, 409·404 변환), 클러스터 테스트 `k8s/test_workspace_repository.py`(맞는 resourceVersion이면 바뀜, 낡은 resourceVersion이면 False이고 CR이 그대로) — 선행: T1
- [ ] T3 [component-idle-stop] 판정 순수 함수 `services/notebook_activity.py`(`IdleDecision`, `judge_status`(결정과 `last_activity`), `judge_kernels`). 단위 테스트 `test_notebook_activity.py`: SPEC 판정 표의 행마다(형식 틀림 여러 가지, `last_activity`가 미래, 커널 0, `NEEDS_KERNELS`, busy·starting·모르는 상태, idle·dead만), 경계(지금 − 마지막 활동 = 유휴 시간이면 유휴) — 선행: 없음
- [ ] T4 [component-idle-stop] 노트북 클라이언트 `services/notebook_service.py`(`NotebookService.get_json`: 주소 조립, `Host` 헤더, 리다이렉트 금지, `timeout_s` 기본 5초, 64KiB까지 반복 읽기, 200·`application/json`·JSON만, `/api/kernels`에 `no_track_activity=1`, 사유 종류만 경고 로그), `dependencies.py`의 `build_notebook_session()`(`trust_env=False`, `DummyCookieJar`), `fakes.py`의 `FakeNotebookService`. 단위 테스트 `test_notebook_service.py`(로컬 `aiohttp.web` 서버: 정상, 3xx를 따라가지 않음, 크기 초과, JSON 아님·content-type 틀림, 5xx, 연결 실패, 타임아웃, 쿠키가 실리지 않음, 로그에 토큰 없음), `test_dependencies.py`(세션 설정) (리뷰) — 선행: T1
- [ ] T5 [component-idle-stop] 유휴 확인 서비스 `services/workspace_idle_service.py`(`check`: SPEC 처리 흐름 3~7단계). 단위 테스트 `test_workspace_idle_service.py`: `ACTIVE`·`UNKNOWN`이면 다시 읽지 않음, `NEEDS_KERNELS`일 때만 `/api/kernels`, 다시 읽은 CR이 없음·uid 다름·정리 중·generation 다름·`Stopped`면 patch 안 함, patch 인자(resourceVersion, annotation = generation + 1), `stop_idle` False면 False, 쿠버네티스 예외는 올림 (리뷰) — 선행: T2, T3, T4
- [ ] T6 [component-idle-stop] metering 끝 사유: `workspace_metering_service.record`가 `Stopped`이고 `idle_stopped`면 `IDLE`. 단위 테스트 `test_workspace_metering_service.py`: annotation = generation이면 `idle`, 어긋나면 `stopped`, 이전 phase가 이미 `Stopped`여도 `idle`(끝 모름) — 선행: T1
- [ ] T7 [component-idle-stop] 반영 연결과 조립: `workspace_reconcile_service.py`(생성자에 `idle`, `_render`가 토큰을, `_record`가 phase를 함께 돌려줌, 트리거 조건일 때 `idle.check`, 예외는 로그만), `dependencies.py`(`build_notebook_service`, `build_workspace_idle_service`, 반영 서비스가 세션을 받음), `operators/main.py`(startup에서 `build_notebook_session()`, cleanup에서 닫음), `fakes.py`의 `FakeIdleService`. 테스트: `test_workspace_reconcile_service.py`(서비스를 직접 만드는 곳 수정, Running·READY·거절 없음·notebook일 때만 부름, `Tenant` 미준비·Pending·Stopped면 안 부름, 반영이 읽은 토큰을 넘김, idle 예외가 결과·status·metering을 바꾸지 않음), `test_dependencies.py`. 기존 반영 테스트가 그대로 통과 — 선행: T5, T6
- [ ] T8 [component-idle-stop] 클러스터 확인: `k8s/conftest.py`(`OPERATOR_TEST_ENV`에 `OPERATOR_NOTEBOOK_ENDPOINT=http://127.0.0.1:8080`, `_OPERATOR_ENV_NAMES`에 새 환경 변수 둘), `k8s/test_workspace_idle.py`(`OPERATOR_IDLE_TIMEOUT_S=20`): 그냥 두면 `Stopped`·구간 `idle`, busy 커널이면 안 멈춤(커널 websocket으로 40초 이상 `sleep`), 노트북 요청이 이어지면 안 멈춤(`/api/contents` 몇 초마다), 유휴로 멈춘 뒤 다시 시작하면 새 구간이 열리고 유저 중지는 `stopped`. 기존 `tests/k8s/` 전체 통과. `deploy/install.sh local`로 배포한 operator(클러스터 안, Service 주소)가 유휴 workspace를 멈추는지 직접 확인(local overlay 유휴 시간을 잠깐 줄였다 되돌림) — 선행: T7
- [ ] T9 [component-idle-stop] 문서: 루트 `CLAUDE.md`(개요 Tier 2, `desiredState` 규칙, operator 권한 근거의 노트북 응답 예외), `backend/CLAUDE.md` 고유 모듈, `deploy/rbac/operator.yaml` 주석, `docs/getting-started.md` 환경 변수, `docs/016-component-metering/spec.md` 넘기는 규칙, `docs/design-notes.md`(5.7 구현, 새 절, 한눈에 보기), `docs/roadmap.md`(체크, 후속 `api-`·`ui-` 두 줄, 현재 상태), `docs/overview.md` Tier 2 설명, `implement.md` 완료 체크리스트 — 선행: T8

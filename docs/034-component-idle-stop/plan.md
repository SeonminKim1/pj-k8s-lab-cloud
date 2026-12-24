# PLAN: component-idle-stop

## 변경 파일
경로는 `backend/` 기준이다.

### `src/models/`
- `workspace_models.py`
  - 상수 `IDLE_STOPPED_GENERATION_ANNOTATION = "k8slab.io/idle-stopped-generation"`.
  - `Workspace`에 두 필드를 더한다.
    - `resource_version: str = ""`(CR `metadata.resourceVersion`, `metadata.get`으로 읽음). 조건부 patch에 쓴다. 기본값은 metadata 없이 모델을 만드는 기존 테스트·가짜를 깨지 않기 위해서다.
    - `idle_stopped_generation: int | None = None`(annotation 값). 정수가 아니면 None이다(유저는 annotation을 쓸 수 없지만 손으로 고친 값을 믿지 않는다).
  - 속성 `idle_stopped`: `spec.desiredState`가 `Stopped`이고 `idle_stopped_generation == generation`이면 True. metering과 후속 `api-` 기능이 같은 판단을 쓴다.

### `src/repository/`
- `workspace_repository.py`: `stop_idle(*, namespace, name, resource_version, idle_generation) -> bool`.
  - merge patch 본문은 `metadata.resourceVersion`, annotation(`idle_generation` 문자열), `spec.desiredState: Stopped`다.
  - 409·404는 False(그 사이 바뀜·없음), 성공은 True. 그 밖의 에러는 올린다.
  - 다시 읽기는 기존 `get(owner_id, name)`을 쓴다.

### `src/services/`
- `notebook_activity.py` (새, 순수 함수): SPEC "판정" 표.
  - `IdleDecision`(`ACTIVE`·`IDLE`·`UNKNOWN`·`NEEDS_KERNELS`).
  - `judge_status(body, *, now, idle_timeout_s)`: `/api/status` 응답 하나로 정한다. 커널이 있고 유휴 후보면 `NEEDS_KERNELS`다. 결과와 함께 해석한 `last_activity`를 돌려준다(성공 로그에 쓴다).
  - `judge_kernels(body)`: `/api/kernels` 응답으로 `ACTIVE`·`IDLE`·`UNKNOWN`을 정한다.
  - 형식 검사(`last_activity`는 시간대 있는 ISO 시각, `kernels`는 0 이상 정수, `execution_state`는 문자열)도 여기서 한다.
- `notebook_service.py` (새, 외부 시스템 래퍼): `NotebookService`. 생성자로 `aiohttp.ClientSession`, `endpoint: str | None`, `timeout_s: float = 5.0`(SPEC 고정값, 테스트만 줄인다)을 받는다.
  - `get_json(*, workspace, host, token, path) -> Any | None`. SPEC "노트북 응답은 믿지 않는다"를 한 곳에서 지킨다.
    - `allow_redirects=False`, 요청 전체 5초.
    - 본문은 64KiB + 1바이트가 될 때까지 반복해 읽고 거기서 멈춘다(`content.read(n)`은 n보다 적게 줄 수 있다).
    - 상태 200·`application/json`·JSON 파싱 성공만 값을 돌려준다. 그 밖은 None이고, 사유 종류(연결, 타임아웃, 상태 코드, 크기, JSON 아님)를 경고 로그로 남긴다. 상태 코드는 "상태 코드 403"처럼 쓴다(SPEC 에러 처리). 토큰·헤더·본문은 싣지 않는다.
    - `/api/kernels`는 `?no_track_activity=1`을 붙인다(빼면 확인이 활동으로 기록된다).
  - 주소는 `endpoint`가 없으면 `http://<이름>.<네임스페이스>.svc:8888`, 있으면 `endpoint`에 `Host: <host>` 헤더를 붙인다(SPEC "노트북 주소").
- `workspace_idle_service.py` (새): `WorkspaceIdleService.check(workspace, *, host, token) -> bool`(멈췄으면 True). SPEC "처리 흐름" 3~7단계다. 생성자로 `NotebookService`, `WorkspaceRepository`, `Clock`, `OperatorSettings`를 받는다.
  - 판정은 `notebook_activity`에 맡긴다. `/api/kernels`는 `NEEDS_KERNELS`일 때만 부른다. 응답 형식이 틀려 `UNKNOWN`이면 이 서비스가 경고 로그를 남긴다(HTTP 실패 경고는 `NotebookService`가 남긴다).
  - 다시 읽은 CR을 uid·정리 중·generation·desiredState로 확인한 뒤 `stop_idle`을 부른다(annotation 값은 다시 읽은 `generation + 1`).
  - 쿠버네티스 예외는 올린다(부르는 쪽이 로그 수준을 정한다).
- `workspace_reconcile_service.py`
  - 생성자에 `idle: WorkspaceIdleService`를 더한다.
  - `_render`가 매니페스트와 함께 토큰을 돌려준다. `_record`는 결과와 함께 계산한 phase를 돌려준다.
  - `reconcile` 끝에서 결과가 `GONE`이 아니고, phase가 `Running`이고, gate가 `READY`이고, apply 거절이 없고, 타입이 활동을 잴 수 있는 것(`spec.type`이 `notebook`, 목록 상수 하나)일 때 `idle.check`를 부른다.
  - 예외는 `Exception`만 잡는다(취소는 전파). `is_transient_error`면 경고, 아니면 스택을 담은 에러 로그다. 반영 결과는 바꾸지 않는다. 자동 중지 뒤 다시 반영할 때는 watch 이벤트가 daemon을 깨운다(`on_workspace_event`, generation ≠ observedGeneration).
- `workspace_metering_service.py`: `record`에서 phase가 `Stopped`이고 `workspace.idle_stopped`이면 끝 사유를 `IDLE`로 바꾼다. 끝 시각 계산은 그대로다.

### `src/operators/`
- `main.py` startup: `build_notebook_session()`으로 세션을 만들어 memo에 두고, 서비스 조립에 넘긴다. cleanup에서 닫는다(세션은 이벤트 루프 안에서 만들어야 해 import 때 만들지 않는다).

### `src/core/`
- `operator_settings.py`
  - `idle_timeout_s`(`OPERATOR_IDLE_TIMEOUT_S`, 기본 1800, 양수).
  - `notebook_endpoint: str | None`(`OPERATOR_NOTEBOOK_ENDPOINT`, 빈 값은 None). 값이 있으면 `http`·`https` scheme과 호스트가 있어야 하고, 경로·쿼리·사용자 정보가 없어야 한다(아니면 `RuntimeError`).
  - 둘 다 기본값을 둬 설정을 직접 만드는 테스트가 몰라도 되게 한다.
- `dependencies.py`
  - `build_notebook_session()`: `aiohttp.ClientSession(trust_env=False, cookie_jar=aiohttp.DummyCookieJar())`. 환경 변수 프록시를 따르지 않고 쿠키를 저장하지 않는다(SPEC "노트북 응답은 믿지 않는다"). 이 함수에 두어 `test_dependencies.py`가 두 설정을 확인한다(`main`은 테스트가 import하지 않는다).
  - `build_notebook_service(session, settings)`, `build_workspace_idle_service(...)`. `build_workspace_reconcile_service`가 세션을 받아 idle 서비스를 넣는다.

### `pyproject.toml`
- 런타임 의존성에 `aiohttp`를 명시한다(kopf가 이미 끌어오는 3.14.5, `uv add aiohttp`). 직접 import하는 라이브러리를 간접 의존에 기대지 않는다.

### `tests/`
| 파일 | 내용 |
|---|---|
| `test_notebook_activity.py` (새) | 판정 표의 행마다: 형식 틀림 여러 가지(없음, 시간대 없음, 음수, 문자열), `last_activity`가 미래, 커널 0, `NEEDS_KERNELS`, busy·starting·모르는 상태, idle·dead만 |
| `test_notebook_service.py` (새) | 로컬 `aiohttp.web` 서버로: 정상 JSON, 3xx를 따라가지 않음(리다이렉트 대상에 요청이 가지 않음), 64KiB 초과, JSON 아님·content-type 틀림, 5xx, 타임아웃(`timeout_s`를 줄여), `Host` 헤더·주소 조립, `/api/kernels`에 `no_track_activity=1`, 응답이 심은 쿠키가 다음 요청에 실리지 않음(`build_notebook_session` 세션으로), 로그에 토큰 없음 |
| `test_workspace_idle_service.py` (새) | `ACTIVE`·`UNKNOWN`이면 다시 읽지 않음, `NEEDS_KERNELS`일 때만 `/api/kernels`, 다시 읽은 CR이 없음·uid 다름·정리 중·generation 다름·`Stopped`면 patch 안 함, patch 본문(resourceVersion, annotation = generation + 1), 409·404면 False |
| `test_workspace_reconcile_service.py` | 트리거 조건(Running·READY·거절 없음·notebook일 때만 부름, `Tenant` 미준비면 안 부름), 반영이 읽은 토큰을 넘김, idle 예외가 결과·status·metering을 바꾸지 않음 |
| `test_workspace_metering_service.py` | `idle_stopped`면 `idle`, 어긋나면 `stopped`. 이전 phase가 이미 `Stopped`여도 `idle`(끝 모름) |
| `test_workspace_models.py` | `resource_version`·annotation 파싱(정수 아님은 None), `idle_stopped` |
| `test_operator_settings.py` | 두 설정의 기본값·검증 |
| `test_dependencies.py` | 조립. `build_notebook_session`의 `trust_env=False`·`DummyCookieJar`(세션은 async 테스트에서 만들고 닫는다) |
| `fakes.py` | `FakeWorkspaceRepository.put`이 generation·resource_version·annotation을 받음(T1), `stop_idle`(resourceVersion이 다르면 False, 같으면 desiredState·annotation을 쓰고 generation·resourceVersion을 올림, T2), `FakeNotebookService`(경로별 응답과 호출 기록, T4), `FakeIdleService`(부른 인자 기록, 예외 주입, T7) |
| `k8s/test_workspace_repository.py` | `stop_idle`: 맞는 resourceVersion이면 바뀜, 낡은 resourceVersion이면 False이고 CR이 그대로 |
| `k8s/test_workspace_idle.py` (새) | PRD 완료 기준 넷. `OPERATOR_ENV_OVERRIDES`로 `OPERATOR_IDLE_TIMEOUT_S=20`. busy 커널은 커널 websocket으로 유휴 시간보다 충분히 긴 `sleep`(40초 이상)을 보내 만든다(`websocket-client`, dev 의존성에 있다). 노트북 요청이 이어지는 경우는 테스트가 `/api/contents`를 몇 초마다 부른다. 준비를 기다린 뒤 "그냥 두는" 동안에는 토큰을 붙인 요청을 보내지 않는다(활동으로 기록된다). 다시 시작한 뒤 유저 중지는 유휴 시간 안에 보낸다 |
| `k8s/conftest.py` | `OPERATOR_TEST_ENV`에 `OPERATOR_NOTEBOOK_ENDPOINT=http://127.0.0.1:8080`을 공통으로 둔다(다른 모듈의 operator도 Running workspace마다 묻는다. 없으면 클러스터 밖에서 `*.svc` 이름 풀이가 실패해 경고가 쌓인다). `_OPERATOR_ENV_NAMES`에 새 환경 변수 둘을 더한다(개발자 셸 값이 새지 않게) |

### `deploy/`
- `rbac/operator.yaml`: `workspaces` `patch` 주석에 "유휴 자동 중지(`spec.desiredState`)"를 더한다. 권한은 그대로다.
- 앱 매니페스트는 바꾸지 않는다(기본값으로 돈다). 클러스터 안 operator는 Service 주소로 붙는다.

### 문서
- 루트 `CLAUDE.md`
  - 개요의 "Tier 2, 아직 없음"을 고친다.
  - "핵심 도메인 — workspace": `spec.desiredState`를 유저와 유휴 자동 중지가 바꾼다.
  - "멀티테넌시·제한"의 operator 권한 근거: "외부 입력을 직접 받지 않는다"에 노트북 응답 예외(판정에만 쓰고 믿지 않는다)를 더한다.
  - "과금"의 유휴 중지 항목은 이미 있다.
- `backend/CLAUDE.md` 고유 모듈: `notebook_activity.py`, `notebook_service.py`, `workspace_idle_service.py`, `Workspace.idle_stopped`, 저장소 `stop_idle`.
- `docs/getting-started.md`: 환경 변수 `OPERATOR_IDLE_TIMEOUT_S`, `OPERATOR_NOTEBOOK_ENDPOINT`.
- `docs/016-component-metering/spec.md`: "다른 기능에 넘기는 규칙"의 `component-idle-stop` 행을 "034에서 annotation = generation으로 정함"으로 바꾼다.
- `docs/design-notes.md`: 5.7을 "구현"으로 고치고, 새 절(활동 측정 실측, `/api/kernels`가 활동으로 기록되는 문제, 유저와 operator가 함께 쓰는 spec)과 "한눈에 보기".
- `docs/roadmap.md`: 체크, 후속 `api-`·`ui-` 두 줄 추가, 현재 상태.
- `docs/overview.md`: Tier 2 표의 유휴 자동 중지 설명이 SPEC과 맞는지 본다.

## 데이터 변경
- 테이블·컬럼·인덱스·제약 변경 없음. 마이그레이션 없음. 끝 사유 `idle`은 이미 허용 값이다(`UsageEndReason.IDLE`, DB CHECK).
- CRD 스키마 변경 없음. annotation은 metadata라 스키마 밖이다.
- 참고한 DB 규칙 파일: 없음(DB 변경 없음).

## 외부 의존성
- JupyterLab HTTP API(`/api/status`, `/api/kernels`). 노트북 이미지 태그를 바꾸면 SPEC "JupyterLab 실측"을 다시 확인한다.
- `aiohttp`: 이미 설치돼 있다(kopf 의존). 런타임 의존성으로 명시만 한다.

## 리스크 / 확인할 것
- **클러스터 안 operator → 노트북 Service 연결**: NetworkPolicy가 operator Pod의 모든 포트를 받도록 돼 있지만, 클러스터 테스트는 operator를 클러스터 밖에서 돌려(Traefik 경유) 이 경로를 보지 않는다. 구현 끝에 `deploy/install.sh local`로 배포한 operator가 유휴 workspace를 멈추는지 직접 확인한다(유휴 시간은 local overlay에서 잠깐 줄여 확인하고 되돌린다).
- **패치와 status 쓰기의 resourceVersion**: 같은 반영 안에서 status를 쓴 뒤 다시 읽으므로 불필요한 409는 없다(리뷰 확인). kopf가 같은 순간 annotation을 쓰면 409가 날 수 있으나, 다음 반영(최대 한 주기 뒤)에서 다시 판정한다. `/api/kernels`는 `no_track_activity`로 부르므로 판정이 늦어지지 않는다.
- **reconcile 반환 구조 변경**: `_render`·`_record`의 반환 타입이 바뀌어 기존 반영 테스트가 함께 바뀐다. 동작은 그대로여야 한다(기존 테스트가 통과해야 한다).

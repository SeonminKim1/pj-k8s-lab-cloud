# PLAN: component-operator-workspace

경로는 `backend/` 기준이다(`deploy/`는 루트).

## 변경 파일

### `src/schemas/`
- 변경 없음. 응답은 `status.phase`·`reason`을 그대로 보여 준다(`api-workspace`).

### `src/models/`
- **`workspace_models.py`**: `WorkspaceReason`(StrEnum) 여섯 값(SPEC "실패 사유 코드"). 사유 코드의 유일한 정의다. `WorkspaceStatus.reason`의 타입은 `str | None`으로 둔다(API는 모르는 값도 읽어야 한다).

### `src/repository/`
- **`k8s_common.py`**: 403 메시지 상수 `QUOTA_EXCEEDED_MESSAGE`(`exceeded quota`), `QUOTA_NOT_READY_MESSAGE`(`status unknown for quota`)를 여기로 옮긴다. 저장소와 `k8s_service.py`가 같은 문구를 쓴다.
- **`workspace_repository.py`**: `patch_status(*, namespace, name, status: WorkspaceStatus) → bool`. operator만 부른다. `TenantRepository.patch_status`처럼 status 서브리소스에 merge patch로 `phase`·`reason`·`observedGeneration`을 쓰고(None은 null로 지움), 404면 False다.
  - 다른 메서드와 달리 `owner_id`가 아니라 네임스페이스를 받는다. `tenant_not_found`는 유저 네임스페이스가 아닌 곳의 CR에도 써야 하기 때문이다. 네임스페이스 이름을 새로 만드는 것이 아니라 CR의 값을 그대로 쓰므로 "`namespace_for`로만" 규칙과 어긋나지 않는다.

### `src/services/`
- **`k8s_service.py`**
  - 생성자에 `apps: AppsV1Api`를 더한다. `_patchers`에 `PersistentVolumeClaim`, `Deployment`, `Service`를 더한다.
  - `apply`에 `field_validation="Strict"`를 붙인다(SPEC "상태 변경", `domain-workspace-crd` 넘김 규칙). tenant 매니페스트에도 적용된다.
  - 에러 변환: 403이면서 메시지에 `status unknown for quota`가 있으면 `K8sTransientError`. `K8sRejectedError`에 `quota_exceeded` 속성(403이고 메시지에 `exceeded quota`)을 더한다.
  - `is_transient_error(error) → bool`: 저장소가 그대로 올리는 원시 예외(`ApiException`, urllib3 `HTTPError`)도 같은 기준(연결 실패·401·409·429·5xx)으로 가른다. 상태 코드 분류는 이 파일 하나에 둔다. handler가 `Tenant` 조회·status 쓰기의 일시적 오류를 경고로 남기는 데 쓴다(SPEC "에러/재시도").
  - 새 조회·삭제. kind는 `_readers`·`_deleters` 표에 둔다(`_patchers`와 같은 방식).
    - `get_owner_uids(*, kind, namespace, name) → OwnedState | None`: 리소스의 uid와 ownerReferences uid 목록. 없으면 None.
    - `delete(*, kind, namespace, name, uid) → None`: Foreground 전파(`propagation_policy`), uid precondition(`body=V1DeleteOptions(preconditions=V1Preconditions(uid=...))`). 404(없음)·409(precondition 불일치)는 조용히 넘어간다. `_call`은 409를 일시적 오류로 바꾸므로, `_call`에 그 호출에서만 무시할 상태 코드(`ignore_statuses`)를 넘겨 변환 전에 걸러 낸다.
    - `get_deployment_replicas(*, namespace, name) → int | None`: `spec.replicas`. 없으면 None.
    - `list_pods(*, namespace, selector) → list[PodState]`, `list_replica_sets(*, namespace, selector) → list[ReplicaSetState]`.
  - `PodState`·`ReplicaSetState`(frozen dataclass)는 tenant의 `NamespaceState`처럼 이 파일에 두고, 상태 계산 모듈이 가져다 쓴다(services 안 import는 위에서 아래로). 상태 계산에 쓰는 것만 담는다. Pod는 종료 중 여부, Ready, 컨테이너 대기 사유들, `PodScheduled=False/Unschedulable` 전환 시각이다. ReplicaSet은 `spec.replicas`와 `ReplicaFailure=True` 메시지다.
- **`workspace_status.py`** (새 파일, 순수 함수): `compute_status(observation, *, now, unschedulable_timeout_s) → (phase, reason)`. SPEC "상태 계산"과 "Pod 실패 신호" 표를 그대로 옮긴다. 입력은 `WorkspaceObservation`(frozen dataclass)이고 담는 것은 다음과 같다.
  - `tenant_found`
  - apply 결과: `applied` / `skipped` / 거절 사유
  - 실효 replicas
  - Pod·ReplicaSet 상태 목록
  - 표만 바꿔 테스트할 수 있게 I/O와 분리한다.
- **`workspace_reconcile_service.py`** (새 파일): `WorkspaceReconcileService(k8s, workspaces, tenants, clock, settings)`. kopf를 import하지 않는다.
  - `reconcile(workspace) → ReconcileOutcome`: SPEC "처리 흐름" 0~6단계. 결과는 다음 중 하나다.
    - `SETTLED`: `Running`·`Stopped`·`Failed`. 다음 반영은 주기 뒤다.
    - `PENDING`: 곧 다시 본다.
    - `GONE`: 지워지는 중이거나 status를 쓸 때 이미 없다.
  - apply 거절 처리
    - `quota_exceeded`는 `quota_exceeded`로, 400·422는 `invalid_manifest`로 바꾼다.
    - 그 밖의 403·404는 `K8sRejectedError`를 그대로 올린다. handler가 에러 로그를 남긴다.
  - `observedGeneration`은 SPEC 규칙대로 정한다. apply를 건너뛴 반영에서는 이전 값을 유지한다.
  - `cleanup(workspace) → bool`: SPEC "삭제 흐름" 1~3단계를 한 번 한다. 이 CR의 것이 하나도 남지 않았으면 True다.
  - 렌더러 리소스의 (kind, 이름) 목록은 `build_manifests` 결과에서 뽑는다. 타입 전용 분기는 없다.
- **`tenant_manifests.py`**: Namespace 라벨에 `pod-security.kubernetes.io/enforce: restricted`를 더한다. 라벨 키는 `k8s_names.py`의 상수로 둔다.
- **`workspace_templates.py`**: 변경 없음. `WORKSPACE_LABEL`을 관찰 selector로 쓴다.

### `src/operators/`
- **`workspace_handlers.py`** (새 파일): `tenant_handlers.py`와 같은 구조로 두고, 함수는 kopf 없이 단위 테스트한다.
  - `reconcile_once(service, body, settings, logger) → float`
    - 반영 시작 때 `dict(body)`를 깊은 복사해 `Workspace.from_k8s`로 바꾼다(SPEC 0단계).
    - 결과별 기다림: `SETTLED`·`GONE`은 `reconcile_interval_s`, `PENDING`은 `retry_s`.
    - 예외별 로그: `K8sTransientError`와 `is_transient_error`가 참인 저장소 예외는 경고와 `retry_s`. `K8sRejectedError`와 그 밖의 `Exception`은 에러(스택 포함)와 `retry_s`.
    - `tenant_handlers.reconcile_once`도 같은 판정을 쓰도록 고친다. 지금은 저장소의 5xx가 에러 로그로 남아 tenant SPEC("일시적 오류는 경고")과 어긋난다.
  - `run_workspace(stopped, body, memo, logger)` daemon
    - 반복할 일: 깨우기 신호를 지운다 → `reconcile_once` → 멈춤 신호, 깨우기 신호, 시간 중 먼저 오는 것을 기다린다.
    - 깨우기 신호는 객체별 memo의 `asyncio.Event`(키 `workspace_wake`)다. daemon과 event handler가 같은 헬퍼(`_wake_event(memo)`: 없으면 만들어 두고 돌려줌)로 얻는다. 둘 다 같은 이벤트 루프에서 돌아 `await` 없이 만들므로 경합이 없다.
  - `on_workspace_event(body, memo)`: 지워지는 중이 아니고 `metadata.generation`이 `status.observedGeneration`과 다르면 깨우기 신호를 켠다.
  - `cleanup_workspace(body, memo, logger)` delete handler
    - `service.cleanup`이 True가 될 때까지 반복한다. 사이에 `retry_s`씩 `asyncio.sleep`한다.
    - 예외를 로그로 남기는 방식은 `reconcile_once`와 같다.
    - `TemporaryError`는 쓰지 않는다(SPEC "에러/재시도").
  - `register_workspace_handlers(settings)`: `kopf.daemon`, `kopf.on.event`, `kopf.on.delete`를 등록만 한다.
- **`main.py`**: startup에서 `build_workspace_reconcile_service`로 조립해 memo에 두고, `register_workspace_handlers(SETTINGS)`를 부른다.

### `src/core/`
- **`operator_settings.py`**: `unschedulable_timeout_s`(`WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`, 기본 300, 0보다 큰 숫자).
- **`dependencies.py`**
  - `build_k8s_service(api_client, settings)`로 `K8sService` 조립을 뽑아 tenant와 함께 쓴다. `K8sService` 생성자에 `apps`가 늘어나므로 `test_dependencies.py`와 기존 `test_k8s_service.py`의 생성자 호출도 고친다.
  - `build_workspace_reconcile_service(api_client, settings)`를 더한다(`SystemClock` 주입).

### `deploy/`
- **`rbac/operator.yaml`**: SPEC "권한" 표의 규칙을 더한다. `workspaces/finalizers` update는 클러스터 테스트에서 거절될 때만 더한다.
- CRD는 바꾸지 않는다(`reason`은 길이만 제한).

### `tests/`
단위 테스트(기본 실행):
- **`test_workspace_status.py`**
  - 상태 표의 행마다 하나씩 확인한다.
  - 실패 신호 표의 행마다 하나씩, 그리고 여러 신호가 겹칠 때의 우선순위를 확인한다.
  - 경계: `unschedulable` 시간 경계, 종료 중 Pod는 무시, `status unknown for quota` 조건은 신호가 아님, replicas 0인 ReplicaSet은 무시.
  - 실효 replicas: apply를 건너뛰었을 때 Deployment 값을 쓰는지, Deployment가 없을 때를 확인한다.
- **`test_workspace_reconcile_service.py`** (가짜 `K8sService`·저장소·시계)
  - 정상 흐름: apply 순서, 거절 뒤 멈춤, `Tenant` 게이트 3가지(없음·유저 네임스페이스 아님은 `Failed`, `Ready` 아님은 apply 없음).
  - `observedGeneration` 규칙, 같으면 쓰지 않음, status 쓰기 404는 `GONE`, 거절 코드별 처리.
  - `cleanup`: 소유한 것만 지움, uid precondition, 남은 것 판정, 남의 리소스만 있으면 True.
- **`test_workspace_handlers.py`**
  - 결과·예외별 기다릴 시간과 로그 수준.
  - 깨우기 신호가 기다림을 끊는지, 반영 중 들어온 신호가 남는지.
  - event handler의 조건(generation 비교, 지워지는 중).
  - delete handler가 True까지 반복하는지, 예외 뒤 다시 하는지.
- **`test_k8s_service.py`**: 새 kind의 apply·조회·삭제 호출, Strict 필드 검증, `status unknown for quota`가 일시적인지, `quota_exceeded` 속성, Pod·ReplicaSet 상태 읽기.
- 기존 파일에 더할 것:
  - `test_tenant_manifests.py`: PSA 라벨.
  - `test_operator_settings.py`: 새 설정.
  - `test_workspace_repository.py`: `patch_status`.
  - `test_workspace_models.py`: `WorkspaceReason`.
  - `test_dependencies.py`: 새 조립 함수.

클러스터 테스트(`tests/k8s/`, `uv run pytest -m k8s`):
- **`conftest.py`**
  - `operator_process`가 `request.module`의 `OPERATOR_ENV_OVERRIDES`(없으면 빈 dict)를 `OPERATOR_TEST_ENV` 위에 덮어 띄운다(fixture 인자에 `request`를 더함). 모듈마다 operator 설정을 다르게 하기 위해서다(SPEC "workspace 클러스터 테스트의 operator 설정").
  - `_OPERATOR_ENV_NAMES`에 `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`를 더해 개발자 셸 값이 테스트 operator로 새지 않게 한다.
  - 정리 헬퍼가 `user-t*`·`t*-client` 네임스페이스의 `Workspace`에서도 kopf finalizer를 뗀다. 그러지 않으면 operator를 멈춘 뒤 네임스페이스 삭제가 멈춘다.
- **`test_operator_workspace.py`** (새 파일): `OPERATOR_ENV_OVERRIDES = {TENANT_QUOTA_CPU: 500m, OPERATOR_RECONCILE_INTERVAL_S: 20, OPERATOR_RETRY_S: 0.5}`. 시나리오와 상한은 SPEC "시간 상한"을 따른다.
  1. 생성 → `Running`, 세 리소스와 라벨·ownerReferences, PSA `restricted` 네임스페이스에서 Pod가 뜸, `observedGeneration`.
  2. `Stopped` → 10초 안에 replicas 0과 `Stopped`, PVC는 남음 → 다시 `Running`.
  3. Service를 지우고 replicas를 손으로 바꾸면 다음 주기에 되돌아옴.
  4. small 둘: 둘째가 `Failed`(`quota_exceeded`) → 첫째를 지우면 둘째가 `Running`.
  5. Foreground 삭제(API 저장소의 `delete`)와 Background 삭제(`kubectl` 기본) → 하위 리소스가 모두 지워진 뒤 CR이 사라짐.
  6. 유저 네임스페이스가 아닌 곳(`t*-client`)의 CR은 `Failed`(`tenant_not_found`)이고, 그 네임스페이스에 미리 둔 같은 이름의 Service는 CR을 지워도 남는다.
  7. `Tenant`가 `Failed`(`namespace_conflict`, 미리 만든 남의 네임스페이스)인 곳의 CR은 apply되지 않고 `Pending`이다. 그 CR을 지워도 삭제가 끝난다.
- **`test_network_policy.py`**: 테스트 Pod에 `seccompProfile: RuntimeDefault`를 더한다. 지금은 operator가 만들지 않은 네임스페이스라 PSA가 걸리지 않지만, `restricted` 조건을 맞춰 두면 operator 네임스페이스로 옮겨도 깨지지 않는다.
- **`test_workspace_api.py`**: operator가 이제 workspace를 반영하므로 Pod가 뜬다. 고칠 곳은 셋이다.
  - `test_round_trip`의 삭제 대기 10초를 SPEC 상한 60초로 늘린다. 하위 리소스와 Pod 종료를 기다리기 때문이다.
  - `_set_finalizers`는 finalizer 목록 전체를 덮어써 kopf finalizer까지 떼어 delete handler를 건너뛴다. 테스트용 HOLD finalizer만 더하고 빼게 바꾼다.
  - `test_limit_counts_deleting`의 workspace 10개는 이제 apply된다. 기본 Quota(CPU 2)에서 small 4개는 Pod가 뜨고 나머지는 `quota_exceeded`가 되는 것을 받아들인다. 이 테스트는 개수 한도만 보므로 결과에 영향이 없고, 끝에서 모두 지운다.

### 문서
- `backend/CLAUDE.md` 고유 모듈: `workspace_status.py`, `workspace_reconcile_service.py`, `workspace_handlers.py`를 새로 적고, `k8s_service.py`·`operator_settings.py`·`tenant_manifests.py`·`k8s_common.py` 항목을 고친다.
- 루트 `README.md`: operator 환경 변수 표에 `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`를 더한다(API 표는 바뀌지 않음).
- `docs/design-notes.md`: 설계 고민 항목과 "한눈에 보기". `docs/roadmap.md` 체크.

## 데이터 변경
- DB: 없음.
- CRD: 없음. `status.reason`은 지금처럼 길이(64자)만 제한한다.
- 기존 데이터 호환
  - 이미 있는 `Workspace`는 operator가 처음 볼 때 반영된다.
  - 이미 있는 유저 네임스페이스는 다음 `Tenant` 반영에 PSA 라벨이 붙는다. 이미 도는 Pod는 그대로다.

## 외부 의존성
- 새 패키지: 없음(kopf, kubernetes는 이미 있다).
- 노트북 이미지 `quay.io/jupyter/minimal-notebook`: 클러스터 테스트가 처음 받는다.

## 설계 대안
| 결정 | 고른 것 | 버린 것과 이유 |
|---|---|---|
| 상태 계산 위치 | 순수 함수 모듈(`workspace_status.py`) | 서비스 안 메서드: 표가 길어 I/O와 섞이면 행마다 테스트하기 어렵다 |
| spec 변경을 빨리 반영 | event handler가 memo의 Event로 daemon을 깨움 | 주기 단축: 모든 workspace의 조회가 늘어난다. update handler: kopf 진행 상태 annotations를 쓰고 daemon과 겹쳐 돈다 |
| 삭제 대기 | delete handler 안에서 기다림 | `TemporaryError`: 정상 기다림이 에러 로그로 남는다(7.1). daemon이 삭제까지 맡기: kopf가 삭제 때 daemon에 멈추라고 한다 |
| 운영 서비스 이름 | `workspace_reconcile_service.py` | `workspace_service.py`는 API 규칙이 이미 쓴다 |

## 리스크 / 확인할 것
- **Strict 필드 검증을 apply에 붙이는 것**: tenant 매니페스트에도 적용된다. tenant 클러스터 테스트를 다시 돌려 확인한다.
- **노트북 이미지 받기 시간**: 처음 실행에서 180초를 넘을 수 있다. 넘으면 상한을 늘리거나 설치 스크립트에서 미리 받는 것을 그때 정한다.
- **`workspaces/finalizers` 권한**: k3s의 admission 설정에 달려 있다. 클러스터 테스트로 확정한다.
- **operator 로그의 권한 거절 검사**: 새 handler가 list·watch 권한을 더 쓴다. 모자라면 기존 검사가 잡는다.
- **클러스터 테스트 시간**: 노트북 Pod를 여러 번 띄워 몇 분 걸린다. 시나리오를 한 모듈에 두고 workspace를 재사용할 수 있는 곳은 재사용한다.
- **단위 테스트로만 확인하는 사유**: `image_pull_failed`, `crash_loop`, `unschedulable`, ReplicaSet 조건으로 나오는 `invalid_manifest`(LimitRange·PSA 위반)는 클러스터에서 재현하지 않는다(이미지·템플릿이 서버 고정이라 재현하려면 테스트 전용 렌더러가 필요하다). `design-notes`에는 이 범위를 "구현(단위 테스트)"로 구분해 쓴다.

## 변경: 2026-12-18 apply의 Strict 필드 검증을 뺀다
- T2 실측: server-side apply는 `fieldValidation` 값(없음·Ignore·Warn·Strict)과 상관없이 스키마에 없는 필드를 500으로 거절한다. Strict는 효과가 없어 `k8s_service.apply`에 붙이지 않는다.
- 위 "리스크"의 Strict 항목은 없어진다. tenant 매니페스트의 apply 방식은 바뀌지 않는다.

## 변경: 2026-12-18 중지는 언제나 Deployment에 반영한다
- 코드 리뷰에서 찾음: 앞 리소스(PVC) 거절이나 `Tenant`가 `Ready`가 아님 때문에 apply 전체를 건너뛰면, `Stopped` 요청이 Deployment에 닿지 않아 Pod가 계속 돈다.
- **`workspace_reconcile_service.py`**: `_apply`가 성공한 kind를 모으고, 렌더러 replicas가 0인데 Deployment가 빠졌으면 `_apply_stop`이 Deployment만 apply한다. `Tenant`가 `Ready`가 아니면 클러스터 Deployment replicas가 1 이상일 때만 한다. 실효 replicas는 "Deployment apply 성공 여부"로 정한다.
- **테스트**: 거절 뒤 중지 반영, 실행 요청은 예외 없음, `Tenant` 미준비 중 중지 반영과 건너뜀, 중지 apply 거절 처리. 중지 예외를 빼는 변이가 테스트 3개에 걸린다.

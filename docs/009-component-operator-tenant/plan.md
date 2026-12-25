# PLAN: component-operator-tenant

경로는 `backend/` 기준이다(`deploy/`는 루트).

## 변경 파일

### `src/schemas/`
- 변경 없음. HTTP API가 없다.

### `src/models/`
- **`tenant_models.py`**
  - `Tenant`에 `uid`(ownerReferences용, 필수)와 `deleting`(`deletionTimestamp` 유무)을 더한다. `from_k8s`가 채운다. 기존 테스트의 가짜 본문(`test_tenant_models.py`, `test_tenant_repository.py`)에 uid를 더한다.
  - `TenantReason`(StrEnum): `namespace_conflict`, `apply_rejected`. 사유 코드의 유일한 정의다.
  - `MAX_WORKSPACES_PER_USER = 10`: Quota `count/workspaces.k8slab.io` 값. `CLAUDE.md` 고정 규칙이다.
- **`k8s_names.py`**: `is_label_key(value)`, `is_label_value(value)`. 라벨 문법의 유일한 정의다(`INGRESS_POD_LABEL` 검증에 쓴다).

### `src/repository/`
- **`tenant_repository.py`**: `patch_status(name, status: TenantStatus) → bool`. status 서브리소스에 merge patch(`patch_cluster_custom_object_status`의 기본 Content-Type)로 `phase`·`namespace`·`reason`을 쓴다(`reason`이 None이면 null로 보내 지운다). `Tenant`가 없으면(404) False. 그 밖의 에러는 바꾸지 않고 올린다. kopf가 에러 로그를 남기고 `OPERATOR_RETRY_S` 뒤 다시 부른다(아래 handler의 `backoff`).

### `src/services/`
- **`tenant_manifests.py`** (새 파일, 순수 함수): `build_tenant_manifests(tenant, settings) → TenantManifests`. 네임스페이스와 네임스페이스 안 리소스 넷(ResourceQuota, LimitRange, NetworkPolicy, RoleBinding)의 dict를 만든다. 라벨, ownerReferences(`controller: true`, `blockOwnerDeletion` 없음), 이름은 SPEC "유저 네임스페이스 리소스"대로다. LimitRange 값은 `SIZE_PRESETS`에서 만든다.
- **`k8s_service.py`** (지금은 빈 클래스): `K8sService(core, networking, rbac, request_timeout_s)`(typed API를 주입받는다). 하위 리소스 조작의 유일한 곳이다(`backend/CLAUDE.md`).
  - `get_namespace(name) → NamespaceState | None`: 이름, 소유자 uid 목록, `Terminating` 여부. 없으면 None.
  - `apply(manifest) → None`: server-side apply(field manager `k8slab-operator`, `force=True`). kind별 typed API(`CoreV1Api`, `NetworkingV1Api`, `RbacAuthorizationV1Api`)의 `patch_*`를 `_content_type="application/apply-patch+yaml"`로 부른다. 처리하는 kind를 표 하나로 둔다. 동적 클라이언트는 만들 때마다 discovery 요청이 나가 쓰지 않는다.
  - `quota_counts(namespace, name, key) → bool`: ResourceQuota `status.used`에 key(`count/workspaces.k8slab.io`)가 있는지.
  - 에러 변환(이 파일에서만):
    - `K8sTransientError`: 연결 실패·타임아웃(urllib3 예외), 401, 409, 429, 5xx.
    - `K8sRejectedError(status, kind, name, message)`: 그 밖의 4xx.
    - 저장소처럼 `call_k8s`(스레드)로 부른다.
- **`tenant_service.py`** (새 파일): `TenantService(k8s_service, tenant_repository, settings)`. SPEC "처리 흐름"을 그대로 옮긴다. 스택 파일 이름 규칙(주입하는 클래스는 `<name>_service.py`)을 따른다.
  - `reconcile(tenant) → ReconcileOutcome`: `READY`, `PENDING`, `FAILED`, `GONE`(지워지는 중이거나 status를 쓸 때 이미 없음) 중 하나. 일시적 오류는 `K8sTransientError`를 그대로 올린다.
  - 상태 계산 결과가 `tenant.status`와 다를 때만 `patch_status`를 부른다.
  - `K8sRejectedError` 처리:
    - 네임스페이스 **안** 리소스 apply의 403·404, Quota 조회의 404: `get_namespace`로 다시 확인해 없거나 `Terminating`이면 `PENDING`(SPEC "에러/재시도"). 있으면 `FAILED`(`apply_rejected`).
    - 네임스페이스 조회·apply의 4xx, 그 밖의 4xx: `FAILED`(`apply_rejected`). 네임스페이스 자체가 거절되면 다시 확인해도 "없음"이라 `PENDING`에 갇히기 때문이다.
  - kopf를 import하지 않는다. 그래서 가짜 객체로 단위 테스트할 수 있다.

### `src/operators/` (새 패키지: operator 엔트리포인트)
stdlib `operator`와 이름이 겹치지 않게 복수형으로 둔다. API의 `routers/`처럼 얇은 층이고, 판단은 `services/`에 둔다.
- **`main.py`**: kopf가 불러오는 모듈.
  - import 때 `load_operator_settings()`를 부른다. 틀리면 import가 실패해 operator가 바로 끝난다(kopf는 시작 handler의 예외를 재시도한다).
  - `@kopf.on.startup`: kopf 설정(SPEC "kopf 설정"). 쿠버네티스 클라이언트를 만들고 `build_tenant_service`로 조립해 `memo`에 둔다.
  - `@kopf.on.cleanup`: 클라이언트를 닫는다.
  - `register_tenant_handlers(settings)`를 부른다.
- **`tenant_handlers.py`**
  - `reconcile_once(service, body, settings, logger) → float`: 반영 한 번을 하고 다음까지 기다릴 초를 돌려준다. `Tenant.from_k8s(body)`로 바꿔 `TenantService.reconcile`을 부른다.
    - `READY`·`FAILED`·`GONE` → `reconcile_interval_s`, `PENDING` → `retry_s`.
    - `K8sTransientError` → 경고 로그, `retry_s`. 그 밖의 `Exception`(`patch_status`의 `ApiException` 등) → 에러 로그(스택 포함), `retry_s`. 취소(`CancelledError`)는 잡지 않는다.
  - daemon `run_tenant(stopped, body, memo, logger)`: `while not stopped`로 `reconcile_once`를 부르고 `await stopped.wait(delay)`로 기다린다. `Tenant` 삭제로 kopf가 멈추라고 하면 기다리던 중에도 바로 끝난다. 서비스와 설정은 `memo`에서 받는다. 반환값은 없다.
  - `register_tenant_handlers(settings)`는 `kopf.daemon(..., backoff=retry_s)(run_tenant)`로 등록만 한다(예외를 모두 잡으므로 backoff는 안전망). 단위 테스트는 `src.operators.main`을 import하지 않는다(import하면 설정을 읽고 handler가 중복 등록된다).
- 실행 명령: `uv run python -m kopf run --standalone --all-namespaces -m src.operators.main`. `pyproject.toml`이 `package = false`라 `kopf` 콘솔 스크립트로 띄우면 `src`를 찾지 못한다(리뷰어 실측). `python -m`은 현재 폴더를 경로에 넣는다.

### `src/core/`
- **`operator_settings.py`** (새 파일): `OperatorSettings`(frozen dataclass)와 `load_operator_settings()`. SPEC "설정"의 환경 변수를 읽고, 틀리면 `RuntimeError`. 수량은 `kubernetes.utils.parse_quantity`로 검증하고 원래 문자열을 그대로 쓴다. 라벨은 `k8s_names`로 검증한다. `K8S_REQUEST_TIMEOUT_S`는 `core/k8s.py`의 함수를 쓴다.
- **`dependencies.py`**: `build_tenant_service(api_client, settings) → TenantService`. `K8sService`, `TenantRepository`, `TenantService`를 조립한다(`build_tenant_repository` 재사용).

### `deploy/`
- **`rbac/operator.yaml`** (새 파일): 서비스 계정 `k8slab-system/k8slab-operator`, ClusterRole·ClusterRoleBinding `k8slab-operator`(SPEC "권한"). 설치 스크립트는 `rbac/`를 통째로 apply하므로 바꾸지 않는다. 네임스페이스 `k8slab-system`은 `api.yaml`에 있고, 파일 이름 순서로 먼저 apply된다.

### `tests/`
단위 테스트(기본 실행):
- `test_operator_settings.py`: 기본값, 환경 변수 적용, 잘못된 수량·0·음수·라벨 문법·주기 값이면 `RuntimeError`.
- `test_tenant_manifests.py`: 다섯 리소스의 이름·값·라벨·ownerReferences, NetworkPolicy `from` 항목이 각각 `namespaceSelector`와 `podSelector`를 함께 가짐, LimitRange가 프리셋과 같음.
- `test_k8s_service.py`: 가짜 typed API로 kind별 apply 호출(field manager, force, content type), 에러 변환 표, 네임스페이스 상태 읽기.
- `test_tenant_service.py`: 가짜 `K8sService`·저장소로 SPEC 상태 표의 줄마다 하나씩, 에러 표의 줄마다 하나씩, 상태가 같으면 쓰지 않음, 지워지는 중이 소유 확인보다 먼저, 403·404 재확인이 네임스페이스 안 리소스에만 적용됨(네임스페이스 자체 403은 `FAILED`), Quota 조회 404 재확인.
- `test_tenant_models.py`, `test_tenant_repository.py`, `test_k8s_names.py`: 더한 필드·함수.
- `test_tenant_handlers.py`: `reconcile_once`가 결과·예외별 기다릴 시간과 로그 수준을 정함, `run_tenant`가 멈춤 신호에 끝남(가짜 서비스·가짜 `stopped`, kopf 실행 없이 함수만).

클러스터 테스트(`tests/k8s/`, `uv run pytest -m k8s`):
- `conftest.py`
  - `operator_process` fixture(모듈 스코프): operator 서비스 계정의 토큰(TokenRequest)으로 만든 kubeconfig를 임시 파일로 쓰고, `KUBECONFIG`와 짧은 주기(`OPERATOR_RECONCILE_INTERVAL_S=2`, `OPERATOR_RETRY_S=0.5`)를 넣어 `sys.executable -m kopf run ...`을 하위 프로세스로 띄운다.
    - 하위 프로세스라 실제 엔트리포인트와 권한을 함께 확인하고, kubeconfig 기본 경로가 import 때 정해지는 문제(`api-auth` T8)도 피한다.
    - 출력은 임시 파일로 보내고(파이프가 차서 멈추지 않게), 테스트가 실패하면 출력한다.
    - kopf `--liveness` 엔드포인트가 응답할 때까지 기다린 뒤 테스트를 시작한다. "10초 안에 `Ready`"는 operator가 준비된 뒤부터 잰다.
    - 끝낼 때 SIGTERM으로 멈춘다.
  - `operator_sa_client` fixture: operator 서비스 계정 가장(impersonation) 클라이언트(`api_sa_client`와 같은 방식). 권한 거절 확인에 쓴다.
  - 정리 규칙 확장: 테스트는 `user-t*`·`t*-client` 네임스페이스, `t*` Tenant, `kube-system`·`k8slab-system`의 `t*` Pod만 만들고 지운다.
  - kopf finalizer: operator 하위 프로세스는 클러스터의 모든 `Tenant`에 finalizer를 붙인다. 테스트가 만든 `Tenant`는 operator를 멈추기 전에 지운다. operator 없이 남은 `t*` Tenant는 finalizer를 지운 뒤 삭제하는 정리 헬퍼를 둔다.
  - 로컬 operator를 켜 둔 채 돌리지 않는다고 주석에 적는다.
- `test_operator_tenant.py`: 생성 → 10초 안에 `Ready`와 다섯 리소스 값, kopf 설정 결과(kopf 기본 접두사 `kopf.zalando.org/` annotations가 없음, `status` 키가 `phase`·`namespace`·`reason`뿐, `default` 네임스페이스에 이 `Tenant`의 이벤트가 없음), Quota 값을 바꾸고 리소스를 지우면 되돌아옴, 네임스페이스 삭제 → `Pending` → `Ready`, 남의 네임스페이스 → `Failed`(`namespace_conflict`)이고 그 네임스페이스가 그대로, operator 실행 중 `Tenant` 삭제가 끝나고 네임스페이스도 지워짐.
- `test_network_policy.py`: `busybox`로 유저 네임스페이스에 HTTP 서버 Pod를 띄우고, 출처 Pod 넷(다른 네임스페이스, `kube-system`의 Traefik 라벨, 다른 네임스페이스의 Traefik 라벨, `k8slab-system`의 operator 라벨)에서 `wget`을 시도한다. 정책 반영 지연 때문에 막힘·통과를 몇 초 동안 다시 확인한다. NetworkPolicy는 관리자 권한으로 `build_tenant_manifests`의 것을 apply한다(operator와 무관하게 정책만 본다).
  - Traefik 라벨 테스트 Pod에는 `app.kubernetes.io/name=traefik`만 붙인다. 실제 Traefik Service의 selector가 `name`·`instance` 두 라벨이라, 둘 다 붙이면 테스트 Pod가 Traefik 엔드포인트에 들어간다(리뷰어 실측).
- `test_rbac.py`(기존)
  - API 서비스 계정: `build_tenant_manifests`의 RoleBinding을 관리자 권한으로 apply한 네임스페이스에서 Secret `get`은 되고 `list`는 거절된다. RoleBinding이 없는 네임스페이스의 `get`은 거절된다. 기존 `test_pod_and_secret_denied`의 Secret `get` 단언과 "RoleBinding이 없는 시점" 주석을 이 기준으로 고친다.
  - operator 서비스 계정(`operator_sa_client`): Pod 생성, Secret `get`, `Workspace` 생성이 거절된다.

### 문서·설정
- `pyproject.toml`·`uv.lock`: `kopf` 추가.
- `README.md`: operator 실행 명령, 환경 변수 표(SPEC "설정"), "로컬 operator와 클러스터 테스트를 함께 켜지 않는다".
- `backend/CLAUDE.md` 고유 모듈: `k8s_service.py`("operator 기능에서 채운다" 문구 교체), `core/k8s.py`(operator startup도 만든다), `src/operators/`(새 층: kopf handler, 판단 없음), `tenant_manifests.py`, `tenant_service.py`, `core/operator_settings.py`, `tests/k8s/conftest.py`(operator 하위 프로세스, 정리 규칙).
- 루트 `CLAUDE.md` 저장소 구성의 `deploy/` 줄: operator 권한 추가.
- `docs/design-notes.md`: 설계 기록과 "한눈에 보기".

## 데이터 변경
- DB: 없음.
- CRD: 없음. `Tenant.status`의 `phase`·`namespace`·`reason`은 이미 스키마에 있다. kopf annotations·finalizer는 `metadata`라 스키마와 상관없다.
- 클러스터 설치물: `deploy/rbac/operator.yaml` 추가. 이미 설치한 클러스터는 `deploy/k3d/install.sh`를 다시 실행하면 된다.

## 외부 의존성
- 새 패키지: `kopf`(1.45 계열, `uv add kopf`).
- 클러스터 테스트가 `busybox` 이미지를 받는다(Docker Hub). 처음 한 번은 느리다.

## 대안과 결정
| 결정 | 버린 대안과 이유 |
|---|---|
| 하위 리소스 apply는 `K8sService`의 typed API + apply content type | 동적 클라이언트는 만들 때마다 discovery 요청이 나가고, kopf 내장 클라이언트는 operator 밖(테스트·이후 API)에서 쓸 수 없다 |
| 판단은 kopf와 무관한 `TenantService`에, kopf는 `src/operators/`의 얇은 층에 | handler 안에 로직을 두면 kopf를 띄워야만 테스트할 수 있다 |
| 클러스터 테스트는 `kopf run` 하위 프로세스 | `kopf.testing.KopfRunner`(같은 프로세스)는 kubeconfig 기본 경로가 import 때 정해져 서비스 계정 토큰으로 바꾸기 어렵고, 실제 실행 명령도 확인하지 못한다 |
| 설정을 import 때 읽음 | 틀린 설정이면 프로세스가 바로 끝난다. 시작 handler에서 예외가 나면 kopf가 재시도해 계속 떠 있다 |
| 반영은 kopf daemon, 기다림·로그 수준은 직접 | 타이머 + `TemporaryError`는 kopf가 정상 `Pending`까지 에러 로그로 남긴다(kopf 1.45 소스) |

## 리스크 / 확인할 것
- daemon이 바로 시작하는지, `Tenant` 삭제 때 기다리던 daemon이 바로 끝나 finalizer가 떨어지는지 handler 작업에서 실측한다.
- typed API의 `patch_*`에 apply content type을 넘기는 방식은 클라이언트 37에서 동작한다(리뷰어 실측: dict 본문만 됨, 문자열 본문은 검증 에러).
- server-side apply로 새 객체를 만들 때 RBAC `create`가 필요한지는 operator 서비스 계정 클러스터 테스트가 확인한다.
- NetworkPolicy 테스트는 Pod를 여러 개 띄워 느리다(1분 안쪽 목표). 너무 느리면 파일을 나눠 따로 돌릴 수 있게 한다.
- 개발자가 로컬 operator를 켜 둔 채 클러스터 테스트를 돌리면 operator가 둘이 된다. README와 `tests/k8s/conftest.py` 주석에 적는다.

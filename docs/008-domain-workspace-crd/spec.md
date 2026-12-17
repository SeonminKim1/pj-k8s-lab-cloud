# Domain: workspace CRD

## 설명
`Tenant`·`Workspace` CRD와, 이를 코드에서 다루는 모델·저장소, `Workspace` → 매니페스트 렌더러를 정의한다.
- API(`api-auth` 수정, `api-workspace`)는 저장소로 CR을 만들고 바꾸고 지운다.
- operator(`component-operator-*`)는 CR 모델과 렌더러를 쓴다. operator의 CR·status 쓰기는 operator 기능에서 더한다.

## CRD (`deploy/crds/`)
그룹 `k8slab.io`, 버전 `v1alpha1`. 두 CRD 모두 `status` 서브리소스를 켜고 카테고리 `k8slab`에 넣는다(`kubectl get k8slab`로 함께 본다).

### `Workspace` (네임스페이스 스코프, 복수형 `workspaces`, 약칭 `ws`)
| 필드 | 타입 | 제약 | 정하는 쪽 |
|---|---|---|---|
| `metadata.name` | str | DNS-1035 label, 1~30자(CEL 검증) | 유저 |
| `metadata.namespace` | str | `user-{유저 ID}`. 스키마로는 막을 수 없어 저장소가 유저 ID로만 정한다 | 저장소 |
| `spec` | object | 필수 | API |
| `spec.type` | str | 필수, `notebook`. 바꿀 수 없음 | 유저 |
| `spec.size` | str | 필수, `small`·`medium`·`large`. 바꿀 수 없음 | 유저 |
| `spec.desiredState` | str | `Running`·`Stopped`, 기본값 `Running` | 유저 |
| `status.phase` | str | `Pending`·`Running`·`Stopped`·`Failed` | operator |
| `status.reason` | str | `Failed`일 때의 고정 코드, 최대 64자. 코드 목록은 `component-operator-workspace` | operator |
| `status.observedGeneration` | int | operator가 반영한 `metadata.generation` | operator |

- `type`·`size`를 바꿀 수 없게 한 것(CEL `self == oldSelf`)은 크기 변경 기능이 없고, PVC 용량은 줄일 수 없기 때문이다(추정: 필요해지면 규칙을 푼다).
- 정의하지 않은 필드는 저장소가 Strict 필드 검증(클라이언트 `field_validation="Strict"`)으로 보내 거절된다. 기본 검증(Warn)은 모르는 필드를 조용히 버린다(둘 다 실측).
- 출력 열: `TYPE`, `SIZE`, `DESIRED`, `PHASE`, `AGE`, 그리고 `-o wide`에서 `REASON`.
- 접속 URL(`status.url`)은 `domain-workspace-notebook`, 그 밖의 status 필드는 필요한 기능에서 더한다. `docs/overview.md` 초안의 `conditions`는 쓰는 곳이 없어 뺀다.

### `Tenant` (클러스터 스코프, 복수형 `tenants`)
| 필드 | 타입 | 제약 | 정하는 쪽 |
|---|---|---|---|
| `metadata.name` | str | 유저 ID 형식(CEL 검증) | API |
| `spec` | object | 필드 없음(한도는 operator 환경 변수) | — |
| `status.phase` | str | `Pending`·`Ready`·`Failed` | operator |
| `status.namespace` | str | `user-{유저 ID}` | operator |
| `status.reason` | str | `Failed`일 때의 고정 코드, 최대 64자 | operator |

- 출력 열: `PHASE`, `NAMESPACE`, `AGE`.

## 권한 (`deploy/rbac/`)
네임스페이스 `k8slab-system`에 API 서비스 계정 `k8slab-api`를 둔다.

| 역할 | 종류 | 권한 | 연결 |
|---|---|---|---|
| `k8slab-api` | ClusterRole | `tenants`: `get`, `create` / `workspaces`: `get`, `list`, `create`, `patch`, `delete` | ClusterRoleBinding으로 `k8slab-api` |
| `k8slab-api-secret-reader` | ClusterRole | `secrets`: `get` | 이 기능에서는 연결하지 않는다. `component-operator-tenant`가 유저 네임스페이스마다 RoleBinding으로 연결한다 |

- `watch`·`update`, `tenants/status`·`workspaces/status`, 하위 리소스는 주지 않는다.
- 로컬에서 API는 개발자의 kubeconfig로 붙는다. 서비스 계정 권한은 통합 테스트에서 가장(impersonation)으로 확인한다.

## 설치 스크립트 (`deploy/k3d/install.sh`)
1. k3d 클러스터 `k8s-lab`이 없으면 만든다.
2. kubectl 컨텍스트가 `k3d-k8s-lab`이 아니면 멈춘다(다른 클러스터에 설치하지 않게).
3. CRD를 apply하고 `Established`까지 기다린다.
4. 권한 매니페스트를 apply한다.
5. Quota 컨트롤러가 `count/workspaces.k8slab.io`를 셀 수 있을 때까지 기다린다(임시 네임스페이스·Quota의 `status.used`를 확인하고 지운다, 최대 10분).
- 5단계가 10분 안에 끝나지 않으면 메시지를 출력하고 실패 코드로 끝난다.
- 모든 단계가 apply·"없으면 만들기"라 여러 번 실행해도 결과가 같다.
- 5단계가 필요한 이유(실측): CRD를 처음 설치한 뒤 2분 40초~4분 50초 동안은(두 번 실측) 그 리소스를 세는 Quota가 있는 네임스페이스에서 생성이 `status unknown for quota`로 모두 거절됐다. 컨트롤러가 리소스를 알게 된 뒤 새로 만든 Quota는 5초 안에 준비됐다.

## 모델

### 공통 값 (`src/models/workspace_models.py`)
- 그룹·버전·복수형 상수, `WorkspaceType`, `WorkspaceSize`, `WorkspaceDesiredState`(`Running`·`Stopped`), `WorkspacePhase`, 크기 프리셋(`SIZE_PRESETS`)을 둔다. 값 목록의 유일한 정의이고, CRD 스키마의 enum과 같은지 테스트로 확인한다.
- job 모델은 크기 프리셋을 여기서 가져다 쓴다(`api-workspace`에서 job 모델을 없앤다).
- 이름 규칙은 `models/k8s_names.py`의 job 이름 규칙을 workspace 이름 규칙으로 바꿔 쓴다(같은 규칙, 이름만 바뀜).

### `Workspace` CR 모델
| 필드 | 쿠버네티스 표기 | 설명 |
|---|---|---|
| `name`, `namespace`, `uid` | `metadata.*` | |
| `generation` | `metadata.generation` | spec이 바뀌거나 삭제가 시작되면 오른다(실측) |
| `created_at` | `metadata.creationTimestamp` | UTC. 쿠버네티스가 초 단위로만 준다(밀리초는 0) |
| `deleting` | `metadata.deletionTimestamp` 유무 | 정리 중이면 True |
| `spec` | `spec` | `type`, `size`, `desired_state` |
| `status` | `status` | `phase`, `reason`, `observed_generation`. operator가 아직 안 썼으면 모두 비어 있다 |

- 쿠버네티스 객체(dict) → 모델, 생성 요청 본문 ↔ 모델 변환을 모델에 둔다. 모르는 필드는 읽을 때 무시한다(쿠버네티스가 더하는 필드 때문).
- `owner_id`는 네임스페이스에서 `user-`를 뗀 값이다. 접두사가 없거나 뗀 값이 유저 ID 형식이 아니면 이 값을 읽을 때 `ValueError`를 낸다(저장소는 `namespace_for()`로 정한 네임스페이스만 읽으므로 따로 처리하지 않는다).

### `Tenant` CR 모델 (`src/models/tenant_models.py`)
- `name`(유저 ID), `created_at`, `status`(`phase`, `namespace`, `reason`).

## 상태
값만 정의한다. 전이 규칙은 `CLAUDE.md` "상태"를 따르고 `component-operator-*`에서 만든다.

## 비즈니스 규칙
- 값 목록(타입·크기·상태)은 `workspace_models.py` 한 곳에서 정하고, CRD 스키마는 이와 같아야 한다(`CLAUDE.md` "입력 검증").
- 개수 제한은 ResourceQuota `count/workspaces.k8slab.io`가 원자적으로 지킨다. 동시 생성에서도 한도만큼만 성공한다(실측: 한도 2에 동시 6개 → 2개 성공).
- 정리 중인 `Workspace`와 같은 이름은 사라질 때까지 만들 수 없다(API 서버가 409).
- CR은 원하는 상태의 저장소(MongoDB `jobs`를 대신함)이므로 CR 읽기·쓰기는 `repository/`의 저장소에서만 한다. 하위 리소스 apply·scale은 외부 시스템 조작이라 operator 기능에서 `services/k8s_service.py`에 둔다(스택 규칙 "외부 시스템은 service 래퍼"). 두 곳 모두 `core/k8s.py`의 클라이언트를 쓴다.
- 네임스페이스 이름은 저장소가 유저 ID로 `namespace_for()`를 불러 정한다. 호출자는 네임스페이스 문자열을 넘기지 않는다.

## 비즈니스 로직

### 접속 (`src/core/k8s.py`)
- 클러스터 안이면 서비스 계정, 밖이면 kubeconfig로 클라이언트를 만든다.
- 요청 타임아웃은 환경 변수 `K8S_REQUEST_TIMEOUT_S`(기본 5초)다.
- 앱 lifespan 연결과 의존성 조립은 처음 쓰는 기능(`api-auth` 수정)에서 한다.

### `TenantRepository` (`src/repository/tenant_repository.py`)
- **`ensure(user_id) → Tenant`**: 만든다. 이미 있으면(409) 조회해서 돌려준다. 동시에 불러도 결과가 같다.
- **`get(user_id) → Tenant | None`**: 없으면 None.

### `WorkspaceRepository` (`src/repository/workspace_repository.py`)
- **`create(owner_id, name, spec) → Workspace`**: 실패는 아래 에러 케이스대로 바꾼다.
- **`get(owner_id, name) → Workspace | None`**: 없으면 None. 정리 중이어도 돌려준다(`deleting`으로 구분).
- **`list(owner_id) → list[Workspace]`**: 정리 중인 것도 포함한다. 네임스페이스가 없으면 빈 목록(실측). 정렬하지 않는다.
- **`set_desired_state(owner_id, name, desired_state) → Workspace`**: `spec.desiredState`만 merge patch한다. status는 건드리지 않는다. 정리 중인 CR도 바뀐다(실측).
- **`delete(owner_id, name) → None`**: Foreground 전파로 지운다. 이미 정리 중이면 성공이다(API 서버가 200, 실측).

### 렌더러 (`src/services/workspace_templates.py`, 순수 함수)
**`build_manifests(workspace) → list[dict]`**: `spec.type`으로 타입별 렌더러를 고른다. notebook은 `domain-job` SPEC의 매니페스트(PVC → Deployment → Service, 보안 기본값, readinessProbe)와 같고 아래만 다르다.

| 항목 | 지금(job) | 바뀐 뒤 |
|---|---|---|
| 라벨 | `job-id: <job ID>` | `k8slab.io/workspace: <이름>`(+ `app.kubernetes.io/managed-by`) |
| selector | `job-id` | `k8slab.io/workspace` |
| ownerReferences | 없음 | 소유 `Workspace`(`apiVersion`, `kind`, `name`, `uid`, `controller: true`, `blockOwnerDeletion: true`) |
| Deployment replicas | 1 | `desiredState`가 `Running`이면 1, `Stopped`면 0 |

- 라벨·selector에 이름을 쓰는 이유: 네임스페이스 안에서 유일하고, 옛 CR이 사라지기 전엔 같은 이름을 다시 쓸 수 없어 이전 리소스와 섞이지 않는다. `kubectl -l`로 찾기도 쉽다.
- job 생성(`JobService`)은 job ID를 `uid` 자리에 넣은 `Workspace`를 만들어 렌더러를 부른다. `api-workspace`에서 없앤다.

## 에러 케이스
저장소는 `ErrorEnum`이 아니라 내부 예외를 던진다. HTTP 응답으로 바꾸는 것은 쓰는 기능의 몫이다.

| 상황 | 쿠버네티스 응답 | 내부 예외 | 쓰는 기능의 결과 |
|---|---|---|---|
| 같은 이름이 있음(정리 중 포함) | 409 `AlreadyExists` | `WorkspaceAlreadyExists` | `api-workspace`가 조회로 정리 중인지 가려 400(중복 / 정리 중) |
| 개수 한도 초과 | 403, 메시지 `exceeded quota` | `WorkspaceQuotaExceeded` | 400 |
| Quota가 아직 준비되지 않음 | 403, 메시지 `status unknown for quota` | `WorkspaceQuotaNotReady` | 400(준비 중) |
| 네임스페이스 없음(생성) | 404, `details.kind: namespaces` | `NamespaceNotFound` | 400(준비 중) |
| 변경·삭제 대상 없음 | 404 | `WorkspaceNotFound` | 404 |
| 네임스페이스가 종료 중(생성) | 403, 메시지 `being terminated` | `NamespaceTerminating`(`api-workspace`에서 추가) | 400(준비 중). 손으로 네임스페이스를 지울 때만 생긴다 |
| `Tenant.ensure`에서 409 뒤 조회가 없음 | — | 바꾸지 않는다(`Tenant`는 지우지 않으므로 생기지 않는다) | 500 |
| 그 밖의 403(권한 없음), 422(스키마 위반), 5xx, 연결 실패·타임아웃(`Tenant`·`Workspace` 공통) | — | 바꾸지 않는다 | 500. 스키마 위반은 API가 먼저 검증하므로 코드 버그다. 가입 중 `Tenant` 생성 실패는 `CLAUDE.md`대로 가입을 성공으로 둔다(`api-auth` 수정) |

- 403의 원인은 메시지로만 가를 수 있다. `exceeded quota`는 클러스터 테스트가 잡는다. `status unknown for quota`는 Quota를 막 만든 몇 초 사이에만 나와 재현이 비결정적이므로, SPEC 단계의 수동 실측으로만 확인했다(가짜 객체 테스트는 변환만 본다).

### 동시 요청
| 상황 | 결과 |
|---|---|
| 한도보다 많이 동시에 생성 | 한도만큼 성공, 나머지 `WorkspaceQuotaExceeded` |
| 같은 이름으로 동시에 생성 | 하나만 성공, 나머지 `WorkspaceAlreadyExists` |
| 같은 유저로 `ensure` 동시 호출 | 모두 같은 `Tenant`를 돌려준다 |
| `set_desired_state`가 동시에 | 마지막 값이 남는다(원하는 상태라 허용) |

## 의존 리소스
- kube-apiserver(CRD, ResourceQuota). PostgreSQL·MongoDB는 쓰지 않는다.
- 공식 `kubernetes` Python 클라이언트(동기). 비동기 앱에서 부르는 방법은 PLAN에서 정한다.

## 다른 기능에 넘기는 규칙
- **`component-operator-tenant`**: Quota의 `status.used`에 `count/workspaces.k8slab.io`가 생긴 뒤에 `Ready`로 바꾼다. 그 전에 만들면 생성이 `status unknown for quota`로 거절된다. API용 Secret RoleBinding을 만들려면 operator에 `k8slab-api-secret-reader`에 대한 `bind` 권한(또는 Secret `get`)이 필요하다.
- **`api-workspace`**
  - 삭제 직후에는 Quota 사용량이 바로 줄지 않는다(실측: 지운 직후 생성이 `exceeded quota`). 한도에서 지우고 곧바로 만들면 잠깐 400이 날 수 있다. 허용할지 SPEC에서 정한다.
  - `created_at`은 초 단위다. 최신순 정렬에서 같은 초는 이름으로 순서를 정한다.
  - 생성 응답 409의 메시지(`object is being deleted`)로 정리 중을 알 수 있지만, 문구에 기대지 않고 조회로 가린다.
  - 상세·변경·삭제는 먼저 조회해 `deleting`이면 404로 끝내고 patch·delete를 부르지 않는다(저장소는 정리 중 CR도 바꾼다).
- **`component-operator-workspace`**: 렌더러가 Deployment `replicas`를 `desiredState`로 정해 넣는다. replicas는 server-side apply로만 바꾸고(고정 field manager, `force=True`) 따로 `scale`을 부르지 않는다. 둘을 섞으면 필드 매니저가 둘이 되어 apply가 충돌하거나 값을 서로 덮어쓴다.
- **`component-operator-workspace`**: API 권한은 클러스터 전체라 `user-`가 아닌 네임스페이스에도 `Workspace`를 만들 수 있다. 그런 CR이나 `Tenant`가 없는 네임스페이스의 CR은 렌더링하지 않고 `Failed`로 둔다.
- **operator 전반**: 생성 요청 본문은 저장소처럼 Strict 필드 검증을 쓴다.

## 확인 필요
- 없음

# PLAN: domain-workspace-crd

코드 경로는 `backend/` 기준, 클러스터 설정은 루트 `deploy/` 기준이다.

## 변경 파일

### `deploy/` (새 폴더)
- **`crds/workspaces.yaml`**, **`crds/tenants.yaml`**: SPEC "CRD" 그대로. 이름 규칙은 루트 수준 `x-kubernetes-validations`(CEL `self.metadata.name`), 변경 금지는 필드의 `self == oldSelf`, 최상위 `required: [spec]`.
- **`rbac/api.yaml`**: 네임스페이스 `k8slab-system`, 서비스 계정 `k8slab-api`, ClusterRole `k8slab-api`·`k8slab-api-secret-reader`, ClusterRoleBinding `k8slab-api`.
- **`k3d/install.sh`**: SPEC "설치 스크립트" 5단계. `set -euo pipefail`. Quota 대기는 임시 네임스페이스 `k8slab-quota-probe`에 Quota를 만들고 `status.used`를 3초 간격으로 최대 100번 확인한 뒤 지운다(중간에 끊겨도 다음 실행이 apply로 이어 간다).

### `src/models/`
- **`workspace_models.py`** (새 파일)
  - 상수 `CRD_GROUP = "k8slab.io"`, `CRD_VERSION = "v1alpha1"`, `WORKSPACE_PLURAL`, `WORKSPACE_KIND`.
  - enum `WorkspaceType`, `WorkspaceSize`(`small`/`medium`/`large`), `WorkspaceDesiredState`(`Running`/`Stopped`), `WorkspacePhase`. 상태 enum에 `Workspace` 접두사를 붙이는 것은 job의 `DesiredState`(소문자 값)와 함께 쓰는 동안 헷갈리지 않게 하기 위해서다.
  - `SizePreset`, `SIZE_PRESETS`(`job_models.py`에서 옮긴다).
  - `WorkspaceSpec`(`type`, `size`, `desired_state` ↔ `desiredState` alias), `WorkspaceStatus`(모두 선택), `Workspace`(SPEC 표). 쿠버네티스 표기 변환은 `Workspace.from_k8s(obj)`, `WorkspaceSpec.to_k8s()`. 읽을 때 모르는 필드는 무시한다(`extra="ignore"`).
  - `owner_id` 프로퍼티: `user-` 접두사를 떼고 `validate_user_id`. 어긋나면 `ValueError`.
- **`tenant_models.py`** (새 파일): `TENANT_PLURAL`, `TENANT_KIND`, `TenantPhase`, `TenantStatus`, `Tenant.from_k8s(obj)`.
- **`job_models.py`**: `SizePreset`·`SIZE_PRESETS`를 지우고 `workspace_models`에서 가져온다. `JobSize`는 별칭으로 바꾸지 않고 그대로 둔다(별칭이면 OpenAPI 컴포넌트 이름이 바뀐다). 프리셋은 `WorkspaceSize(job_size.value)`로 찾고, 두 enum의 값이 같은지 테스트로 확인한다.
- **`k8s_names.py`**: `WORKSPACE_NAME_MAX_LENGTH`, `is_workspace_name`, `validate_workspace_name`, `WorkspaceName`을 더한다. job 이름 함수는 이것을 부르게 바꾼다(에러 문구 `JOB_NAME_RULE`은 job API 응답이 쓰므로 그대로 둔다). 패턴은 CRD와 비교할 수 있게 공개 문자열 상수 `USER_ID_PATTERN`·`WORKSPACE_NAME_PATTERN`으로 꺼내고, 컴파일한 정규식은 그 상수로 만든다.

### `src/repository/`
- **`k8s_common.py`** (새 파일): 저장소가 함께 쓰는 헬퍼.
  - `call_k8s(fn, **kwargs)`: 동기 클라이언트 호출을 `asyncio.to_thread`로 돌리고 `_request_timeout`을 붙인다.
  - `error_message(error) → str`, `error_kind(error) → str | None`: `ApiException.body`(JSON)의 `message`·`details.kind`. 본문이 JSON이 아니면 빈 값.
- **`workspace_repository.py`** (새 파일): `WorkspaceRepository(api: CustomObjectsApi, request_timeout_s: float)`.
  - 내부 예외 `WorkspaceAlreadyExists`, `WorkspaceQuotaExceeded`, `WorkspaceQuotaNotReady`, `NamespaceNotFound`, `WorkspaceNotFound`를 이 모듈에 둔다(user 저장소와 같은 방식).
  - SPEC의 다섯 메서드. 생성은 `field_validation="Strict"`, 변경은 merge patch(`{"spec": {"desiredState": ...}}`), 삭제는 `propagation_policy="Foreground"`.
- **`tenant_repository.py`** (새 파일): `TenantRepository(api, request_timeout_s)`. `ensure`, `get`.

### `src/services/`
- **`workspace_templates.py`** (새 파일, `job_templates.py`를 옮겨 고침): `build_manifests(workspace)`가 타입별 렌더러(`Protocol`을 값으로 둔 dict)를 고른다. `build_notebook_manifests(workspace)`는 SPEC 표의 차이(라벨, selector, ownerReferences, replicas)만 바뀐다. 이미지·포트·라벨 상수도 옮긴다.
- **`job_templates.py`**: 지운다.
- **`job_service.py`**: 모듈 함수 `render_job_manifests(job_id, namespace, name, template)`가 job ID를 `uid`로 넣은 `Workspace`(`generation=1`, `created_at`=지금, `desiredState=Running`)를 만들어 `build_manifests`를 부른다. 매니페스트가 필요한 job 테스트도 이 함수를 쓴다.
- **`k8s_service.py`**: 그대로 둔다(operator 기능에서 하위 리소스 조작을 채운다).

### `src/core/` / `src/main.py`
- **`core/k8s.py`** (새 파일)
  - `load_k8s_request_timeout() → float`: `K8S_REQUEST_TIMEOUT_S`(기본 5). 양수가 아니면 `ValueError`.
  - `build_k8s_api_client() → ApiClient`: `KUBERNETES_SERVICE_HOST`가 있으면 클러스터 안 설정, 없으면 kubeconfig. 전역 설정을 바꾸지 않게 새 `Configuration`에 읽는다(`config.load_incluster_config(client_configuration=...)`, `config.new_client_from_config()`).
- `dependencies.py`·`main.py`: 바꾸지 않는다(첫 사용 기능에서 연결).

### 테스트
기본 실행(`uv run pytest`)에는 클러스터가 필요 없다. 클러스터 테스트는 새 마커 `k8s`를 달고 `tests/k8s/`에 둔다(`uv run pytest -m k8s`). DB 통합 테스트(`integration`)와 나눠 둘 중 하나만 띄워도 돌릴 수 있게 한다.

| 파일 | 확인하는 것 |
|---|---|
| `tests/test_workspace_models.py` | `from_k8s` 왕복(`desiredState`, 시각, `deletionTimestamp` → `deleting`, status 없음), 모르는 필드 무시, `owner_id` 추출·잘못된 네임스페이스 예외, `to_k8s` 표기 |
| `tests/test_tenant_models.py` | `from_k8s`, status 없음 |
| `tests/test_crd_schema.py` | `deploy/crds/*.yaml`을 읽어 enum이 Python enum과 같고, 이름 CEL 규칙이 `k8s_names.py`의 패턴·길이 상수로 만든 기대 문자열(`^...$` 앵커 포함)과 정확히 같다 |
| `tests/test_job_models.py` | `JobSize`와 `WorkspaceSize`의 값이 같다 |
| `tests/test_workspace_templates.py` | `test_job_templates.py`를 옮겨 고친다. 보안 기본값, readinessProbe, 라벨·selector, ownerReferences, `Stopped`면 replicas 0, 리소스 dict 비공유 |
| `tests/test_workspace_repository.py` | 가짜 `CustomObjectsApi`로 에러 변환(409, 403 두 메시지와 그 밖의 403, 404 `namespaces`·그 밖의 404, 500), 호출 인자(Strict, Foreground, patch 본문, 네임스페이스 = `user-{id}`) |
| `tests/test_tenant_repository.py` | 가짜로 `ensure`의 409 → 조회, `get` 404 → None |
| `tests/test_k8s.py` | 타임아웃 환경 변수(기본값, 0·음수·문자 → `ValueError`) |
| `tests/test_job_service.py` | 라벨 단언을 `k8slab.io/workspace`로 |
| `tests/test_job_schemas.py`, `tests/integration/test_job_repository.py` | `job_templates.build_notebook_manifests` 대신 `job_service.render_job_manifests` |
| `tests/k8s/conftest.py` | 컨텍스트가 `k3d-k8s-lab`이 아니면 실패. 테스트마다 `user-t<16진수>` 네임스페이스를 만들고 끝나면 지운다. API 서비스 계정 가장 클라이언트(`Impersonate-User` 헤더) |
| `tests/k8s/test_install.py` | 설치 스크립트를 두 번 실행해 모두 종료 코드 0, CRD `Established`, `kubectl get tenants,workspaces -A` 종료 코드 0 |
| `tests/k8s/test_crd_validation.py` | 저장소를 거치지 않고 원시 요청으로: `spec` 없음, 없는 타입·크기·상태, 31자·대문자·숫자로 시작하는 이름, `type`·`size` 변경, 모르는 필드(Strict) 거절. 유저 ID 형식이 아닌 `Tenant` 이름 거절. `desiredState` 기본값 `Running`, status 변경이 generation을 올리지 않음 |
| `tests/k8s/test_rbac.py` | 가장 클라이언트로 권한 표의 허용 동작(`workspaces` 생성·조회·목록·patch·삭제, `tenants` 생성·조회) 성공. `workspaces` watch, `workspaces/status` 변경, Pod·Deployment 생성, Secret 조회는 403 |
| `tests/k8s/test_workspace_repository.py` | 실제 클러스터: 다섯 메서드 왕복, 같은 이름 → `WorkspaceAlreadyExists`, 같은 이름 동시 생성 → 하나만 성공, 없는 네임스페이스 생성 → `NamespaceNotFound`·목록 → `[]`, 없음 → `WorkspaceNotFound`. 더미 finalizer를 붙인 정리 중 CR로 `get`의 `deleting=True`, `set_desired_state`·재`delete` 성공, 같은 이름 생성 → `WorkspaceAlreadyExists`(끝나면 finalizer를 뗀다). Quota 3인 네임스페이스에 동시 8개 → 3개 성공·5개 `WorkspaceQuotaExceeded`. Quota를 막 만든 직후 생성이 `WorkspaceQuotaNotReady`일 수 있어, 동시 생성 전에 `status.used`가 채워지기를 기다린다 |
| `tests/k8s/test_tenant_repository.py` | `ensure` 동시 5번이 모두 같은 `Tenant`, `get` 없음 → None. 테스트용 `Tenant`는 끝나면 지운다 |

- `WorkspaceQuotaNotReady` 변환은 실제 클러스터에서 재현이 느리고(CRD 첫 설치 직후만) 불안정해 가짜 객체 테스트로만 확인한다. 메시지 문구는 이번 실측(SPEC)을 근거로 한다.

### 문서
- 루트 `CLAUDE.md` "저장소 구성" 표에 `deploy/` 행을 더한다.
- `backend/CLAUDE.md` 고유 모듈: `core/k8s.py`, `workspace_models.py`·`tenant_models.py`(값 목록의 유일한 정의, CRD와 함께 고침), `workspace_templates.py`(`job_templates.py` 대신), `workspace_repository.py`·`tenant_repository.py`(CR 접근·에러 변환은 여기서만), `k8s_service.py` 설명 갱신. 테스트 예외에 `k8s` 마커를 더한다.
- 루트 `README.md`: k3d 설치 방법, 환경 변수 `K8S_REQUEST_TIMEOUT_S`, `uv run pytest -m k8s`.
- `pyproject.toml` 마커 설명과 `addopts`(`-m 'not integration and not k8s'`).

- `backend/CLAUDE.md`에 레이어 규칙의 예외로 "CR은 원하는 상태의 저장소라 `repository/`에 둔다(스택 규칙의 'repository는 DB만', '외부 시스템은 service 래퍼'의 예외)"를 적는다.

## 데이터 변경
| 항목 | 내용 |
|---|---|
| DB 테이블 | 없음 |
| 쿠버네티스 스키마 | CRD `workspaces.k8slab.io`, `tenants.k8slab.io` 새로 생성(`v1alpha1`) |
| 기존 데이터 | 없음(새 CRD). MongoDB `jobs`에 이미 저장된 매니페스트는 옛 라벨(`job-id`) 그대로 남는다. operator가 apply하지 않고 `api-workspace`에서 컬렉션째 없앤다 |

## 외부 의존성
- 새 패키지: 개발 의존성에 `pyyaml`(CRD 파일을 읽는 테스트용, `kubernetes`가 이미 끌어오지만 직접 쓰므로 명시).
- 로컬 도구: `k3d`, `kubectl`, Docker.

## 설계 선택
| 고민 | 고른 것 | 버린 것과 이유 |
|---|---|---|
| CR 접근 위치 | `repository/`(원하는 상태의 저장소) | `services/k8s_service.py` 하나에 모두: 저장소 교체(MongoDB → CR)라는 흐름이 흐려지고, 하위 리소스 조작과 권한 경계가 섞인다 |
| 동기 클라이언트를 async 앱에서 | `asyncio.to_thread` | `kubernetes_asyncio`: `CLAUDE.md`가 공식 클라이언트로 정했다. 호출이 짧고(타임아웃 5초) 수가 적다 |
| 스키마와 코드의 값 목록 일치 | CRD YAML을 손으로 쓰고 테스트로 비교 | Python 모델에서 CRD 생성: CEL 규칙·출력 열까지 생성기를 만들어야 해 이 규모에 비해 크다 |
| 클러스터 테스트 마커 | `k8s` 새 마커 | `integration`에 합치기: DB와 클러스터를 모두 띄워야만 돌아간다 |
| 서비스 계정 권한 확인 | 가장(impersonation) | 서비스 계정 토큰으로 kubeconfig 만들기: 스크립트가 늘고 토큰 관리가 생긴다 |

## 리스크 / 확인할 것
- **Quota 메시지에 기댄 403 구분**: 쿠버네티스 버전이 바뀌면 문구가 바뀔 수 있다. `tests/k8s/`가 `exceeded quota`를 잡고, 못 잡으면 500으로 떨어진다(조용히 잘못된 400이 나가지는 않는다).
- **Quota 사용량 반영 지연**: 동시 생성 테스트가 앞 테스트에서 지운 CR의 사용량에 영향받지 않게 테스트마다 새 네임스페이스를 쓴다.
- **개발 클러스터 오염**: 테스트는 `user-t*` 네임스페이스와 `t`로 시작하는 `Tenant`만 만들고 지운다. 다른 컨텍스트에서는 실행하지 않는다.
- **kubectl 버전 차이 경고**(클라이언트 1.37, 서버 1.35): 동작에는 영향이 없다.

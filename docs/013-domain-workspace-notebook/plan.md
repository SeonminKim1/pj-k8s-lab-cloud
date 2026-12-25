# PLAN: domain-workspace-notebook

## 변경 파일

### `src/models/`
- `workspace_models.py`: `WorkspaceStatus.url`(alias 없음, `str | None`, 최대 300자). 상수 `WORKSPACE_URL_MAX_LENGTH = 300`.
- `k8s_names.py`: `is_dns_name`(소문자 label들, 전체 길이 한도)을 더한다. 설정 검증이 쓴다. 이름 형식 규칙은 이 모듈에만 둔다는 규칙을 따른다.

### `src/services/`
- **새 순수 함수 모듈 `workspace_access.py`**: 접속 정보의 유일한 정의.
  - `WorkspaceAccess`(frozen dataclass: `host`, `token`).
  - `workspace_host(uid, domain) → str`: `w` + SHA-256(uid) 앞 16자 + `.` + 도메인.
  - `workspace_url(host, scheme, port) → str`: `{scheme}://{host}[:{port}]/`.
  - `new_token() → str`, `is_token(value) → bool`(`[A-Za-z0-9_-]{43}`), `token_hash(token) → str`(SHA-256 앞 16자).
  - 렌더러에서 떼는 이유: 렌더러는 매니페스트 모양만, 이 모듈은 값 규칙만 맡는다. API(`api-workspace-access`)도 토큰 형식 검사를 여기서 가져다 쓴다.
- `workspace_templates.py`
  - `build_manifests(workspace, *, access)`, `build_notebook_manifests(workspace, *, access)`, `_Renderer` Protocol에 `access`를 더한다.
  - Secret(`data.token` = base64), Ingress(`ingressClassName: traefik`, host, `/` Prefix → Service `http`)를 더한다. 순서는 PVC → Secret → Deployment → Service → Ingress다.
  - 컨테이너 env `JUPYTER_TOKEN`(secretKeyRef). Pod template annotation `k8slab.io/token-hash`. 토큰이 `""`이면 Secret 데이터와 annotation 값도 빈 값이다(삭제 흐름 전용).
  - 상수: `TOKEN_SECRET_KEY = "token"`, `TOKEN_HASH_ANNOTATION`, `INGRESS_CLASS = "traefik"`.
- `k8s_service.py`
  - kind 표 셋에 `Secret`(core)·`Ingress`(networking)를 더한다.
  - `get_secret_token(namespace, name, owner_uid) → str | None`: 404면 None. 이 uid가 소유자가 아니거나 `token`이 없거나 형식이 틀려도 None. 값은 `is_token`으로 검사해 돌려준다. 403·일시적 오류는 올린다.
  - **본문을 감추는 kind 집합 `_SENSITIVE_KINDS = {"Secret"}`**: `_call`에서 이 kind면 바꾼 예외의 메시지를 바꾸고 `from None`으로 원래 예외를 잇지 않는다. 메시지는 Quota 초과면 `QUOTA_EXCEEDED_MESSAGE`, Quota 준비 전이면 `QUOTA_NOT_READY_MESSAGE`, 아니면 `""`다. `K8sRejectedError` 생성자와 `quota_exceeded` property는 그대로 둔다(직접 만드는 테스트 11곳에 닿지 않는다).
- `workspace_reconcile_service.py`
  - `_resolve_access(workspace) → WorkspaceAccess | None`: tenant gate가 `NOT_FOUND`이면 부르지 않는다. 호스트는 설정의 도메인으로 만든다. 토큰은 `get_secret_token`의 값이고, None이면 `new_token()`이다.
  - `reconcile`: gate 다음에 접속 정보를 정해 `build_manifests`에 넘긴다. `_record`에 `url`을 넘겨 `WorkspaceStatus.url`을 채운다. `NOT_FOUND`이면 `url=None`이다.
  - `cleanup`: `WorkspaceAccess(host=..., token="")`로 렌더링한다.
  - `_apply`의 Secret 거절 경고는 메시지 없이 남는다. 래퍼가 이미 메시지를 비우므로 코드 분기는 없다.

### `src/core/`
- `operator_settings.py`: `workspace_host_domain`, `workspace_url_scheme`, `workspace_url_port: int | None`. 검증 함수 `_dns_name`, `_choice`, `_optional_port`. 도메인 길이 한도는 200자다(spec 근거).

- `tenant_manifests.py`: RoleBinding `k8slab-operator-secret-manager`(ClusterRole 같은 이름 → `k8slab-system/k8slab-operator`)를 더한다. 이름 상수 `OPERATOR_SECRET_MANAGER_NAME`. 순서는 기존 RoleBinding 다음이다. `Tenant` `Ready` 판정은 "모두 apply 성공 + 개수 Quota" 그대로라 코드 변경이 없다.

### 그 밖
- `deploy/crds/workspaces.yaml`: `status.url`(string, `maxLength: 300`).
- `deploy/rbac/operator.yaml`
  - ClusterRole `k8slab-operator`: `ingresses`에 get·create·patch·delete, `clusterroles` `bind`의 `resourceNames`에 `k8slab-operator-secret-manager`를 더한다.
  - 새 ClusterRole `k8slab-operator-secret-manager`: `secrets`에 get·create·patch·delete. ClusterRoleBinding은 만들지 않는다.
- `deploy/k3d/install.sh`: `k3d cluster create "${CLUSTER}" -p "8080:80@loadbalancer"`.
- 문서: 루트 `CLAUDE.md` "operator 권한" 규칙(Secret은 유저 네임스페이스에만), `docs/009-component-operator-tenant/spec.md` 리소스 표와 `implement.md` 변경 섹션, `backend/CLAUDE.md`(workspace_access·workspace_templates·k8s_service·tenant_manifests·operator_settings 항목), README(설정이 있으면), `docs/roadmap.md`, `docs/design-notes.md`와 "한눈에 보기".

## 테스트
| 파일 | 확인 |
|---|---|
| `tests/test_workspace_access.py`(새 파일) | 호스트 형식·결정성·uid가 다르면 다름, URL 포트 유무, 토큰 형식·해시 |
| `tests/test_workspace_templates.py` | 순서 5개, Secret base64, env secretKeyRef, **Deployment·Pod spec 어디에도 토큰 원문이 없음**(매니페스트를 문자열로 만들어 검사), annotation, Ingress 모양, 빈 토큰 |
| `tests/test_k8s_service.py` | Secret·Ingress kind 표, `get_secret_token`의 404·남의 것·형식 틀림·403·일시적 오류, Secret 거절 메시지가 비고 `__cause__`가 None, Secret Quota 초과 판정 |
| `tests/test_workspace_reconcile_service.py` | 있는 토큰 재사용, 없으면 새 토큰, 조회 403·일시적 오류면 apply 없이 올림, `status.url` 기록·`NOT_FOUND`면 None, cleanup이 Secret·Ingress도 지움 |
| `tests/test_operator_settings.py` | 세 설정의 기본값·잘못된 값 |
| `tests/test_crd_schema.py` | `status.url` maxLength = 상수 |
| `tests/test_tenant_manifests.py`·`tests/test_tenant_service.py` | 리소스 여섯과 순서, 새 RoleBinding 모양 |
| `tests/k8s/test_operator_tenant.py` | `Ready` 때 새 RoleBinding이 있음 |
| `tests/k8s/test_workspace_notebook.py`(새 파일) | 아래 "클러스터 테스트" |
| `tests/k8s/test_rbac.py` | 기존 `test_operator_pod_secret_workspace_denied`(RoleBinding 없는 네임스페이스의 Secret 거절)는 그대로 둔다. 더할 것: 유저 네임스페이스에서는 operator가 Secret get·create·patch·delete를 할 수 있음, 시스템 네임스페이스(`kube-system`)는 거절, Ingress 허용, 새 ClusterRole bind 허용 |
| `tests/test_workspace_reconcile_service.py`의 `FakeK8s` | Secret 저장·`get_secret_token` |

### 클러스터 테스트 (`operator_process` + k3d Traefik)
1. workspace를 만들고 `Running`을 기다린다. `status.url`의 호스트로 `127.0.0.1:8080`에 `Host` 헤더를 붙여 요청한다.
   - 토큰이 있으면 `/api/contents`가 200이다.
   - 토큰이 없거나 틀리면 403이다(실측).
2. 커널을 만들고 Traefik을 거쳐 websocket(`/api/kernels/{id}/channels?token=`)을 연결해 `kernel_info_request`에 응답을 받는다. `Host`와 브라우저와 같은 `Origin`을 보낸다. 토큰으로 인증한 요청은 Jupyter가 Origin 검사를 건너뛰므로 Origin 검사 자체는 확인하지 않는다(spec "의존 리소스" 실측).
3. 토큰 원문이 다음 어디에도 없다: CR(`-o json`), Deployment·Pod(`-o json`), operator 로그, 노트북 컨테이너 로그.
4. 중지 → 시작 뒤 같은 토큰으로 200이다.
5. Secret을 손으로 지우면 새 토큰이 생기고 Pod가 다시 떠서 새 토큰으로 200, 옛 토큰은 거절이다. 새 Pod가 Ready이고 옛 Pod가 없어진 뒤에 확인한다(그 전에는 Service가 옛 Pod로 보낼 수 있다).
6. 삭제하면 Ingress·Secret이 남지 않는다. 기존 `test_delete_removes_children_first`의 kind 목록에도 더한다.

## 데이터 변경
- CRD `status.url` 추가. 기존 CR은 다음 반영에서 채워진다.
- 이 기능을 배포하면 기존 workspace의 Deployment가 env·annotation 추가로 한 번 다시 뜬다(spec에서 받아들임).
- DB 변경 없음.

## 외부 의존성
- websocket 테스트는 `kubernetes`의 의존성으로 이미 설치된 `websocket-client`를 쓴다. dev 그룹에 명시만 하고 lock 버전은 바뀌지 않는다.
- 외부 DNS(sslip.io)는 테스트에서 쓰지 않는다.

## 리스크 / 확인할 것
- JupyterLab이 `JUPYTER_TOKEN`을 읽는지, 시작 로그에서 토큰을 가리는지, Traefik 경유 websocket이 Origin 검사를 통과하는지(클러스터 테스트 1~3). 실패하면 멈추고 spec을 고친다.
- 렌더러 시그니처가 바뀌어 `build_manifests`를 부르는 곳(reconcile·cleanup·테스트)을 모두 고친다.
- `K8sRejectedError` 생성자 변경이 기존 테스트의 가짜 예외 생성에 닿는다.

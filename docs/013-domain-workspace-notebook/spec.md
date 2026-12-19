# Domain: workspace 접속(notebook URL·토큰)
- **설명**: notebook workspace마다 클러스터 밖에서 닿는 접속 URL과 노트북 토큰을 둔다. operator가 Ingress·Secret을 만들고 URL을 `status.url`에 쓴다. API(이어지는 `api-workspace-access`)는 URL을 CR에서, 토큰을 Secret에서 읽어 소유자에게 보여 준다.
- 이름은 `domain-`이지만 operator 동작과 권한도 바꾼다. 그래서 템플릿에 "operator 동작"·"권한"·"설정" 절을 더했다.

## 모델

### `Workspace.status` (CRD에 필드 추가)
| 필드 | 타입 | 설명(형식·제약, 누가 값을 정하는지) |
|---|---|---|
| `url` | string, 최대 300자, 없을 수 있음(실제 최대 약 233자: `https://` 8 + `w`·해시·점 18 + 도메인 200 + `:65535` 6 + `/` 1. 호스트 전체도 218자로 253자 한도 안) | 접속 URL(`{scheme}://{host}[:{port}]/`). operator가 반영할 때마다 설정으로 다시 계산해 쓴다. 소유 `Tenant`를 찾지 못했으면(`tenant_not_found`) 지운다. `phase`와 상관없이 쓴다(`running`이 아니면 열어도 응답이 없다) |

### 토큰 Secret (유저 네임스페이스)
| 항목 | 값 |
|---|---|
| 이름 | workspace 이름(다른 하위 리소스와 같다. kind가 달라 겹치지 않는다) |
| 데이터 | `data`(base64)의 키 `token` 하나. 값은 `secrets.token_urlsafe(32)`(43자, 256비트). `stringData`는 쓰지 않는다(쓰기 전용 필드라 server-side apply의 필드 소유가 `data.token`과 어긋난다). managedFields에는 경로만 남고 값은 없다 |
| 라벨·ownerReferences | 다른 하위 리소스와 같다(`controller: true`, `blockOwnerDeletion: true`) |
| 타입 | `Opaque` |

### 접속 호스트 (사용자 결정: 불투명 ID)
- 호스트는 `w{h}.{WORKSPACE_HOST_DOMAIN}`이다. `h`는 CR `uid`의 SHA-256 앞 16자(16진수)다. 예: `w3f9a1c0d2b7e4a51.127.0.0.1.sslip.io`.
- **이름·유저 ID를 넣지 않는 이유**
  - 배포 때 HTTPS 인증서를 받으면 호스트가 공개 인증서 기록(CT 로그)에 영구히 남는다. sslip.io DNS에도 조회된다. 유저가 지은 이름을 밖에 남기지 않는다.
  - 이름(30자)과 유저 ID(형식상 58자)를 한 DNS label(63자)에 넣을 수 없다. label을 나누면 `*.도메인` 와일드카드 인증서가 덮지 못한다. 또 유저 ID에 `-`가 있어 `이름-유저ID`로 이으면 서로 다른 workspace가 같은 호스트가 될 수 있다.
- uid는 CR마다 달라, 지우고 같은 이름으로 다시 만들면 URL도 바뀐다. 16자(64비트)라 클러스터 안 충돌은 무시한다.
- 호스트는 비밀이 아니다. 접근은 토큰이 막는다(`CLAUDE.md` "유저·인증").

## 상태
- 새 상태값은 없다. `phase` 계산(`docs/011-component-operator-workspace/spec.md` "상태 계산")은 바뀌지 않는다. Ingress·Secret apply 거절도 기존 "apply 거절" 표를 따른다(Quota 초과·400·422 → `Failed`).

## 비즈니스 규칙
- **토큰은 workspace를 지울 때까지 그대로다**(사용자 결정). 중지·시작에도 바뀌지 않는다.
- **토큰 원문은 Secret에만 있다.** CR, Deployment·Pod spec, 로그에 두지 않는다. 컨테이너에는 환경 변수 `JUPYTER_TOKEN`을 `secretKeyRef`로만 넘긴다.
- **토큰이 바뀌면 Pod를 다시 띄운다.** Pod template에 토큰의 SHA-256 앞 16자를 annotation(`k8slab.io/token-hash`)으로 단다. 환경 변수는 컨테이너가 시작할 때만 읽히므로, 이것이 없으면 Secret을 새로 만든 뒤에도 노트북이 옛 토큰을 쓴다. 256비트 난수의 해시라 원문을 알아낼 수 없다.
- **노트북은 workspace마다 다른 호스트(origin)다.** 같은 호스트의 경로로 나누면 한 유저의 노트북 JavaScript가 다른 유저 노트북의 쿠키를 읽을 수 있다.
- 단, sslip.io처럼 여러 유저가 상위 도메인을 함께 쓰면, 한 노트북이 상위 도메인 쿠키를 심는 공격(cookie tossing)은 막지 못한다. 배포 단계에서 도메인을 정할 때 다시 본다(`## 확인 필요`).

## operator 동작 (`workspace_reconcile_service.py`, `workspace_templates.py`)

### 렌더러
- **`build_manifests(workspace, access) → 매니페스트 목록`**: 입력에 접속 정보 `access`(호스트, 토큰)를 더한다. 렌더러는 계속 순수 함수다. 난수는 operator가 만들어 넘긴다.
- apply 순서는 PVC → Secret → Deployment → Service → Ingress다. Secret이 Deployment보다 먼저 있어야 Pod가 `CreateContainerConfigError`에 걸리지 않는다.
- 노트북 컨테이너에 `JUPYTER_TOKEN`(secretKeyRef, 키 `token`)을 넣는다. readinessProbe(`/api`, 토큰 없이 응답)는 그대로다.
- Ingress
  - `ingressClassName: traefik`.
  - 규칙 하나: 호스트 → 경로 `/`(Prefix) → Service의 `http` 포트.
  - TLS는 넣지 않는다(배포 단계).
- 삭제 흐름에서 Secret 소유 확인이 403이면 그 Secret은 기다리지 않는다. operator의 Secret 권한은 `Tenant`가 만든 RoleBinding이 있는 유저 네임스페이스에만 있어, 권한이 없는 곳 중 유저 네임스페이스가 아닌 곳과 `Tenant` 충돌 네임스페이스에는 operator가 Secret을 만들 수 없었다. 정리 중인 유저 네임스페이스는 RoleBinding이 Secret보다 먼저 지워질 수 있어 Secret이 남아 있을 수 있지만, 네임스페이스와 함께 지워진다. 어느 경우든 CR이 사라진 뒤 가비지 컬렉터가 ownerReferences로 지운다. 이것은 "하위 리소스가 하나도 남지 않은 것을 확인한 뒤 finalizer를 뗀다"(`CLAUDE.md` "삭제")의 예외다. 다른 kind의 403은 기존대로 올린다.
- 삭제 흐름은 지금처럼 렌더러 목록으로 지울 대상을 정한다. 렌더러 계약: 토큰 `""`를 받아들인다. 삭제 흐름은 호스트만 계산하고 토큰은 `""`로 넘긴다(kind·이름만 쓴다). Secret·Ingress도 같은 방식으로 ownerReferences를 확인하고 지운다.

### 반영 한 번 (기존 "처리 흐름"에 더하는 단계)
1. 소유 `Tenant` 확인(기존 2단계) 뒤, `Tenant`가 `Ready`여서 apply할 때만 토큰을 정한다.
   - Secret `{이름}`을 읽는다. ownerReferences에 이 CR의 uid가 있고 `token` 값이 형식(`[A-Za-z0-9_-]{43}`)에 맞으면 그 값을 쓴다.
   - 404이거나, 이 CR의 것이 아니거나, 형식이 틀리면 새로 만든다. apply가 Secret을 그 값으로 덮어쓰고, annotation이 바뀌어 Pod가 다시 뜬다. 네임스페이스가 아직 없을 때도 404다.
   - 403·일시적 오류는 새로 만들지 않고 올린다(상태를 바꾸지 않고 다시 시도). 새로 만들면 토큰이 바뀌고 Pod가 다시 뜬다.
   - `Tenant`가 `Ready`가 아니어서 apply를 건너뛰는 반영은 토큰을 정하지 않는다. 중지 예외는 언제나 토큰 없이(빈 값) 렌더링한 Deployment로 replicas 0을 반영한다. Pod가 뜨지 않으므로 토큰이 필요 없고, Secret 권한이 없는 네임스페이스(`Tenant` 충돌 등)에서도 멈출 수 있어야 한다(구현 중 클러스터 테스트에서 찾음). annotation이 한 번 바뀌어 replicas 0인 ReplicaSet이 하나 생긴다. 다음 `Ready` 반영에서 Secret과 annotation이 함께 맞춰진다.
   - `Ready`인데 앞 리소스(PVC 등)가 거절되고 `Stopped`이면 중지 예외가 반영마다 Deployment를 apply한다. 이때도 토큰 없는 Deployment를 쓴다. 새 토큰의 해시를 넣으면 Secret이 없는 동안 반영마다 annotation이 바뀌어 replicas 0인 ReplicaSet이 쌓인다(리뷰에서 찾음).
2. 호스트는 CR uid와 설정으로 계산한다.
3. 나머지 apply·관찰·상태 계산은 그대로다. status를 쓸 때 `url`을 함께 계산한다.

### 로그
- 토큰·Secret 본문은 어떤 수준의 로그에도 남기지 않는다.
- Secret 요청(조회·apply·삭제)의 쿠버네티스 에러는 래퍼(`K8sService`) 한 곳에서 막는다. 바꾼 예외(`K8sRejectedError`·`K8sTransientError`)에 쿠버네티스 메시지를 싣지 않고, 원래 `ApiException`(응답 본문 포함)을 잇지 않는다(`from None`). 그래서 경고 로그, 올린 예외, kopf traceback 어디에도 본문이 남지 않는다. kind·이름·상태 코드는 남긴다.
- Secret 거절의 Quota 초과 판단은 메시지를 비우기 전에 한다.

## 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| Secret·Ingress apply가 Quota 초과·400·422로 거절 | `quota_exceeded` / `invalid_manifest` | `Failed`. 뒤의 리소스는 apply하지 않는다(기존 규칙) |
| Secret·Ingress apply가 그 밖의 403·404로 거절(권한 설정 누락, 네임스페이스 정리 중) | 없음 | 올려서 상태를 바꾸지 않고 다시 시도(기존 규칙) |
| Secret 조회가 일시적 오류 | 없음 | 상태를 바꾸지 않고 다시 시도. 새 토큰을 만들지 않는다 |
| Secret 조회가 403(권한 누락, 네임스페이스 정리 중) | 없음 | 올려서 상태를 바꾸지 않는다. 새 토큰을 만들지 않는다 |
| Secret 조회가 404 | 없음 | 새 토큰을 만든다 |
| 누가 Secret을 지움 | 없음 | 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`)에 새 토큰으로 다시 만들고 Pod가 다시 뜬다. 옛 토큰은 쓸 수 없다 |
| 누가 Secret의 토큰을 형식에 맞는 다른 값으로 바꿈 | 없음 | 그 값을 쓴다. Pod는 annotation이 바뀌어 다시 뜬다 |
| 같은 이름의 남의 Secret·Ingress가 있음 | 없음 | 다른 하위 리소스와 같다. apply가 소유를 가져오고, 남의 토큰은 쓰지 않는다 |

## 권한
| 대상 | 리소스 | 동사 | 범위 |
|---|---|---|---|
| operator ClusterRole `k8slab-operator` | `networking.k8s.io` `ingresses` | `get`, `create`, `patch`, `delete` | 클러스터 전체(다른 하위 리소스와 같다) |
| 새 ClusterRole `k8slab-operator-secret-manager` | `""` `secrets` | `get`, `create`, `patch`, `delete` | **유저 네임스페이스에만**(사용자 결정). operator가 `Tenant`를 반영할 때 유저 네임스페이스마다 RoleBinding으로 자기 서비스 계정(`k8slab-system/k8slab-operator`)에 묶는다 |
| operator ClusterRole `k8slab-operator` | `clusterroles` `k8slab-operator-secret-manager` | `bind` | 위 RoleBinding을 만들려면 필요하다(API 쪽 `k8slab-api-secret-reader`와 같은 방식) |

- **operator에게 클러스터 전체 Secret 권한을 주지 않는다.** operator의 버그나 실수로 시스템 네임스페이스(`kube-system` 등)의 Secret에 닿지 않는다. 기존 클러스터 테스트(`test_operator_pod_secret_workspace_denied`)가 확인하는 성질이고, 그대로 둔다.
- **뚫린 operator는 막지 못한다.** operator의 `rolebindings create`와 `bind`는 네임스페이스를 가리지 않으므로, `kube-system`에 이 ClusterRole의 RoleBinding을 자기 앞으로 만들 수 있다. 이 경로가 없어도 `deployments create`가 클러스터 전체라 시스템 네임스페이스에 Pod를 띄울 수 있다. 이것은 "operator가 뚫리면 모든 네임스페이스에 닿는다"는 기존 대가(`CLAUDE.md` "멀티테넌시·제한")에 들어간다. 실제로 막으려면 ValidatingAdmissionPolicy로 operator의 RoleBinding·하위 리소스 생성을 `user-*` 네임스페이스로 제한한다(`## 확인 필요`).
- 유저 네임스페이스 리소스가 여섯이 된다. `Tenant`는 이 RoleBinding까지 만든 뒤 `Ready`다. 이미 있는 `Tenant`는 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`)에 RoleBinding이 생긴다. 그 전의 Secret 조회·apply 403은 "그 밖의 403"이라 상태를 바꾸지 않고 다시 시도한다.
- API의 권한은 바꾸지 않는다. Secret `get`은 이미 유저 네임스페이스의 RoleBinding으로 있다.

## 설정 (operator 환경 변수)
| 이름 | 기본값 | 규칙 |
|---|---|---|
| `WORKSPACE_HOST_DOMAIN` | `127.0.0.1.sslip.io` | DNS 이름(소문자 label들, 전체 200자 이하). 호스트의 뒤 부분 |
| `WORKSPACE_URL_SCHEME` | `http` | `http` 또는 `https`. URL에만 쓴다(Ingress에 TLS를 넣지 않는다) |
| `WORKSPACE_URL_PORT` | `8080` | 빈 값(기본 포트) 또는 1~65535. URL에만 쓴다 |

- 설정을 바꾸면 `status.url`은 다음 반영에서 바로 바뀌지만, Ingress 호스트는 `Tenant`가 `Ready`인 반영에서만 바뀐다. 잠깐 어긋나는 것을 받아들인다.
- 이 기능을 배포하면 기존 workspace는 Deployment에 env·annotation이 더해져 한 번 다시 뜬다(받아들인다).
- 기본값은 로컬 k3d다. `deploy/k3d/install.sh`의 클러스터 생성에 `-p "8080:80@loadbalancer"`를 넣는다(지금 클러스터는 이미 이 포트로 열려 있다).
- 클러스터 테스트는 외부 DNS(sslip.io)에 기대지 않는다. `127.0.0.1:8080`에 `Host` 헤더를 붙여 보낸다.

## 의존 리소스
- 쿠버네티스: Secret, Ingress(networking.k8s.io/v1), k3s 기본 Traefik(`ingressClassName: traefik`, 네임스페이스 `kube-system`)
- NetworkPolicy: Traefik Pod에서 오는 트래픽은 이미 허용한다(`component-operator-tenant`)
- JupyterLab 이미지(k3d 실측, 2026-12-18)
  - `JUPYTER_TOKEN` 환경 변수(secretKeyRef)로 토큰을 받는다. 맞는 토큰은 200, 없거나 틀리면 `/api/contents`가 403이다. `Authorization: token ...` 헤더도 된다.
  - 시작 로그의 접속 URL은 `?token=...`, 요청 로그는 `?token=[secret]`으로 가린다.
  - Traefik을 거친 원격 Host와 커널 websocket이 동작한다. 토큰으로 인증한 요청은 Jupyter가 Origin 검사를 건너뛴다(토큰이 있으면 허가된 것). 그래서 Origin 검사는 이 기능이 확인할 대상이 아니다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-workspace-access` | URL은 `status.url`로 모든 workspace 응답에 싣고, 토큰은 Secret `{이름}`의 `token`에서 읽어 상세에만 싣는다. Secret이 없거나 이 CR의 uid가 ownerReferences에 없으면 토큰을 싣지 않는다(정리 중 경합, 남의 Secret). 응답과 로그에 Secret 본문을 남기지 않는다 |
| `ui-workspace-*` | 열기 버튼은 `{url}lab?token={토큰}`으로 연다. 토큰이 브라우저 기록에 남는 것은 받아들인다 |
| 배포 | URL 설정 세 값을 정한다. TLS를 붙이기 전에 실제 유저에게 열지 않는다. Traefik access log를 켜면 `?token=`이 남으므로 끈 채로 두거나 쿼리를 지운다. 공용 상위 도메인(sslip.io)의 cookie tossing을 다시 본다 |
| `component-idle-stop` | JupyterLab `/api/status`는 토큰이 필요하다. operator가 Secret의 토큰으로 부른다 |

## 확인 필요
- operator 쓰기를 `user-*` 네임스페이스로 제한하는 ValidatingAdmissionPolicy: 지금은 하지 않는다(위 "권한"). 배포 전에 할지 정한다.
- 공용 상위 도메인의 cookie tossing: 한 노트북이 `127.0.0.1.sslip.io` 같은 상위 도메인에 쿠키를 심으면 다른 workspace 요청에도 실린다. JupyterLab은 토큰 로그인 뒤 서명 쿠키와 `_xsrf`를 쓰므로 영향이 있는지 확인되지 않았다. 지금은 로컬 전용이라 배포 단계로 미룬다.

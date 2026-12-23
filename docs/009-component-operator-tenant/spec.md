# Component: operator — Tenant

## 역할
`Tenant` CR마다 유저 네임스페이스 `user-{유저 ID}`와 그 안의 한도·격리·권한 리소스를 멱등으로 맞추고, 결과를 `Tenant.status`에 쓴다. 첫 operator 기능이라 operator 프로세스의 실행 방식과 공통 설정도 여기서 정한다.

## 실행 방식
- kopf operator. API와 별도 프로세스이고 하나만 실행한다. 구동 위치는 스택 연결 값의 lifespan이 아니라 `kopf run`이다(`CLAUDE.md` "operator 패턴": API와 별도 프로세스).
- 이 기능에서는 개발 PC에서 kubeconfig의 현재 컨텍스트로 실행한다. kopf와 operator 코드의 쿠버네티스 클라이언트가 같은 kubeconfig를 읽는다.
- 모든 네임스페이스를 본다(kopf의 클러스터 전체 모드). `Tenant`는 클러스터 스코프이고, 이후 `Workspace`는 모든 유저 네임스페이스에 있기 때문이다.

### kopf 설정
| 항목 | 값 | 이유 |
|---|---|---|
| peering | 쓰지 않음(standalone) | operator는 하나만 돈다. peering은 별도 CRD와 권한이 필요하다 |
| 이벤트 기록(posting) | 끔 | 클러스터 스코프 객체의 이벤트는 `default` 네임스페이스에 쌓이고 권한이 더 필요하다. 처리 결과는 operator 로그와 `status`로 본다 |
| CRD 스캔(scanning) | 끔 | kopf는 클러스터 전체 모드에서 CRD를 watch해 새 리소스를 찾는다. 다루는 리소스가 정해져 있어 필요 없고, 끄지 않으면 CRD 읽기 권한이 없다는 경고가 계속 남는다 |
| 진행 상태·마지막 처리 spec | annotations, 접두사 `k8slab.io` | `docs/overview.md` "구현 방침". CRD `status`는 스키마에 정의한 필드만 쓴다. `Tenant`는 daemon만 있어 지금은 쓰이지 않고, 이후 `Workspace` handler를 위한 공통 설정이다 |
| handler 반환값 | 쓰지 않는다 | 반환값은 kopf가 `status`에 쓰려 한다 |

## 트리거 조건
`Tenant`마다 kopf daemon(객체별 반복 작업) 하나로만 반영한다. 생성·시작(resume)·타이머 handler는 두지 않는다.
| 시점 | 동작 |
|---|---|
| kopf가 `Tenant`를 처음 볼 때(생성, operator 시작) | daemon이 시작되어 곧바로 한 번 반영한다 |
| 결과가 `Pending`이거나 일시적 오류 | `OPERATOR_RETRY_S`초 기다린 뒤 다시 반영한다(재시도 상한 없음). 일시적 오류는 경고 로그 |
| 예상 밖 예외 | 에러 로그(스택 포함)를 남기고 `OPERATOR_RETRY_S`초 뒤 다시 반영한다 |
| 결과가 `Ready`나 `Failed` | `OPERATOR_RECONCILE_INTERVAL_S`초 기다린 뒤 다시 반영한다. 누가 바꾸거나 지운 리소스를 되돌리고, 놓친 이벤트를 메운다(`CLAUDE.md` "operator 패턴") |
| `Tenant`가 지워지기 시작함 | kopf가 daemon에 멈추라고 알린다. 기다리던 중이면 바로 끝나고, 반영 중이면 그 반영을 끝까지 하고 끝난다(취소하지 않는다). kopf가 daemon이 끝나기를 기다리는 시간(`instant_exit_timeout`)을 요청 타임아웃 × 10초로 둔다. 기본값은 거의 기다리지 않아, 반영 중이던 daemon은 60초 뒤 다시 확인될 때까지 finalizer가 남는다(kopf 1.45 소스) |

- 반영 하나로 통일한 이유: kopf는 타이머·daemon을 생성·시작 handler와 따로(동시에) 돌린다. 함께 두면 같은 반영이 겹쳐 늦게 끝난 쪽이 앞선 상태를 덮어쓸 수 있다. daemon 하나면 객체 하나의 반영은 한 번에 하나다.
- 타이머 대신 daemon인 이유: 타이머에서 다음 실행을 당기려면 kopf `TemporaryError`를 던져야 하는데, kopf는 이것을 항상 에러 로그("failed temporarily")로 남긴다(kopf 1.45 소스 확인). 정상적인 `Pending`까지 에러로 찍혀 진짜 설정 오류가 묻힌다. daemon은 기다리는 시간과 로그 수준을 직접 정한다.
- daemon은 매번 그 객체의 최신 상태(kopf가 이벤트마다 갱신하는 body)를 읽는다.
- `Failed`는 운영자가 고쳐야 풀리는 문제라 짧게 재시도하지 않는다.

- 지워지는 중인 `Tenant`(`deletionTimestamp`가 있음)는 반영하지 않는다.
- `Tenant`에는 삭제 handler가 없다. 그래도 kopf는 daemon·타이머가 있는 객체에 자기 finalizer(`kopf.zalando.org/KopfFinalizerMarker`)를 붙인다(실측, kopf 1.45, daemon). operator가 돌고 있으면 삭제 때 daemon을 멈추고 떼어 삭제가 끝난다. operator가 꺼져 있으면 돌아올 때까지 삭제가 멈춘다.

## 처리 흐름 (`Tenant` 하나)
1. 네임스페이스 `user-{Tenant 이름}`을 조회한다.
   - 있고 `Terminating`이면 `Pending`으로 쓰고 끝낸다. 지워진 뒤 다음 반영에서 다시 만든다. 소유 확인보다 먼저 본다: `Tenant`를 지우고 같은 이름으로 다시 만들면 옛 네임스페이스가 옛 uid를 단 채 지워지는 중일 수 있다.
   - 있는데 ownerReferences에 이 `Tenant`의 uid가 없고, 같은 이름의 `Tenant`(그룹 `k8slab.io`)가 소유자이면 `Pending`으로 쓰고 끝낸다. 옛 `Tenant`는 이미 없으므로 GC가 곧 지운다. `Tenant`가 지워진 뒤 GC가 네임스페이스를 지우기 시작하기 전의 틈이다(코드 리뷰에서 찾음).
   - 그 밖에 ownerReferences에 이 `Tenant`의 uid가 없으면 `Failed`(`namespace_conflict`)로 쓰고 끝낸다. 그 네임스페이스는 바꾸지 않는다.
2. 네임스페이스를 server-side apply로 만든다(이미 있으면 라벨·ownerReferences만 맞춘다).
   - 1단계에서 없다고 본 직후 누가 같은 이름을 만들면, apply가 그 네임스페이스에 이 `Tenant`의 ownerReferences를 덧붙인다. `user-*` 네임스페이스는 operator만 만들므로 이 짧은 경합은 받아들인다.
3. 네임스페이스 안의 ResourceQuota 둘(개수, 실행), LimitRange, NetworkPolicy, RoleBinding 셋(API Secret, operator Secret, API Quota)을 server-side apply로 만든다. 개수 Quota를 먼저 만든다.
4. 개수 Quota(`user-workspace-count`)의 `status.used`에 `count/workspaces.k8slab.io`가 있는지 본다.
5. 상태를 계산하고, 지금 `status`와 다를 때만 쓴다.

| 관찰 결과 | `phase` | `reason` | `namespace` |
|---|---|---|---|
| 네임스페이스가 남의 것 | `Failed` | `namespace_conflict` | 그 이름 |
| 리소스 apply가 거절됨(아래 "에러/재시도") | `Failed` | `apply_rejected` | 그 이름 |
| 네임스페이스가 지워지는 중, 또는 같은 이름의 옛 `Tenant`가 소유자 | `Pending` | 없음 | 그 이름 |
| 다 만들었지만 Quota가 아직 workspace 개수를 세지 않음 | `Pending` | 없음 | 그 이름 |
| 다 만들었고 Quota가 workspace 개수를 셈 | `Ready` | 없음 | 그 이름 |

- 상태는 이전 값과 상관없이 매번 이 표로 다시 정한다(`CLAUDE.md` "유저·인증"). `Failed`도 원인이 사라지면 다음 반영에서 바뀐다.
- `reason`은 `Failed`일 때만 쓰고, 그 밖에는 지운다. 쿠버네티스 메시지는 `status`에 싣지 않고 operator 로그에만 남긴다.
- 새 네임스페이스의 Quota는 0.1초 안에 workspace 개수를 세기 시작한다(실측, 설치 스크립트가 Quota 컨트롤러 준비를 기다린 뒤). 그래서 `Tenant`는 보통 첫 반영이나 첫 재시도에서 `Ready`가 된다.
- **`Ready`까지 걸리는 시간**: operator가 돌고 있으면 `Tenant`를 만든 뒤 10초 안에 `Ready`다. 클러스터 테스트는 이 값을 상한으로 쓴다.
- `Ready`는 마지막 반영 시점의 관찰이다. 그 뒤 누가 네임스페이스나 Quota를 지우면 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`초)까지 `Ready`가 낡은 채로 남는다.

## 유저 네임스페이스 리소스
모든 리소스에 라벨 `app.kubernetes.io/managed-by=k8slab-operator`, `k8slab.io/tenant=<유저 ID>`와 `Tenant`의 ownerReferences(`controller: true`)를 붙인다. `blockOwnerDeletion`은 붙이지 않는다. `Tenant` 삭제가 네임스페이스 정리를 기다릴 이유가 없기 때문이다.

| 리소스 | 이름 | 내용 |
|---|---|---|
| Namespace | `user-{유저 ID}` | 라벨과 ownerReferences만 |
| ResourceQuota | `user-workspace-count` | `count/workspaces.k8slab.io` = 10만. 다른 키를 넣지 않는다(아래) |
| ResourceQuota | `user-quota` | `requests.cpu`·`limits.cpu` = `TENANT_QUOTA_CPU`, `requests.memory`·`limits.memory` = `TENANT_QUOTA_MEMORY`, `requests.storage` = `TENANT_QUOTA_STORAGE`, `persistentvolumeclaims` = `TENANT_QUOTA_PVC` |
| LimitRange | `user-limits` | 컨테이너: 기본 requests·limits = small 프리셋, 최대 = large 프리셋(CPU·메모리). PVC: 최대 = large 프리셋 저장 용량. 값은 `SIZE_PRESETS`에서 만든다 |
| NetworkPolicy | `allow-ingress-and-operator` | 네임스페이스의 모든 Pod에 들어오는 트래픽은 아래 둘만 허용. 나가는 트래픽은 정하지 않는다(막지 않음) |
| RoleBinding | `k8slab-api-secret-reader` | ClusterRole `k8slab-api-secret-reader`(Secret `get`)를 서비스 계정 `k8slab-system/k8slab-api`에 묶는다 |
| RoleBinding | `k8slab-operator-secret-manager` | ClusterRole `k8slab-operator-secret-manager`(Secret `get`·`create`·`patch`·`delete`)를 서비스 계정 `k8slab-system/k8slab-operator`에 묶는다. operator가 workspace 토큰 Secret을 다루는 권한을 유저 네임스페이스에만 준다(`docs/013-domain-workspace-notebook/spec.md` "권한") |
| RoleBinding | `k8slab-api-quota-reader` | ClusterRole `k8slab-api-quota-reader`(ResourceQuota `get`)를 서비스 계정 `k8slab-system/k8slab-api`에 묶는다. 쿼터 조회 API용이다. operator는 같은 권한을 이미 가져 `bind` 없이 묶는다(`docs/028-api-quota/spec.md`) |

- **개수 Quota를 나누는 이유**: Quota 컨트롤러는 같은 네임스페이스에서 그 Quota가 세는 리소스(PVC·Pod 등)가 지워지면 Quota의 모든 키를 다시 센다. 이때 workspace 개수를 최신이 아닌 캐시로 세어 낮게 덮어쓰고, 그 사이 한도를 넘는 생성이 통과한다(k3d 실측). 개수만 세는 Quota는 workspace 변화에만 다시 세어진다. 옛 `user-quota`에 있던 개수 키는 같은 field manager의 server-side apply가 다음 반영에서 지운다.

NetworkPolicy의 허용 출처(`ingress.from`). 각 항목은 `namespaceSelector`(라벨 `kubernetes.io/metadata.name`)와 `podSelector`를 **한 항목 안에** 함께 넣어 AND로 묶는다. 둘로 나누면 OR가 되어 그 네임스페이스의 모든 Pod, 또는 유저 네임스페이스 안의 그 라벨 Pod가 허용된다(`namespaceSelector` 없는 `podSelector`는 정책의 네임스페이스만 본다. 클러스터 테스트로 확인).
| 출처 | 네임스페이스 | Pod 라벨 |
|---|---|---|
| Ingress 컨트롤러 | `INGRESS_NAMESPACE` | `INGRESS_POD_LABEL` |
| operator | `k8slab-system` | `app.kubernetes.io/name=k8slab-operator` |

- 같은 네임스페이스 안의 Pod끼리도 막힌다. workspace끼리 통신할 일이 없다.
- 노드에서 Pod로 가는 readinessProbe는 막히지 않는다(옛 설계 실측, k3s).
- operator 출처는 operator가 클러스터 안 Pod로 돌 때(배포) 쓰인다. 이 기능에서는 같은 라벨을 단 테스트 Pod로 규칙만 확인한다.
- LimitRange는 템플릿이 requests·limits를 고정하므로 안전망이다. 프리셋을 바꾸면 함께 바뀐다.

## 상태 변경(Side effect)
- **쿠버네티스**: 위 다섯 리소스를 server-side apply(field manager `k8slab-operator`, `force=True`)로 쓴다. 손으로 바꾼 값은 다음 반영에서 operator 값으로 돌아간다. 손으로 더한 필드는 그대로 남는다.
- **`Tenant.status`**: `phase`, `namespace`, `reason`을 status 서브리소스로 쓴다(값이 바뀔 때만).
- **`Tenant.metadata`**: kopf가 finalizer를 쓴다. daemon만 있어 변경 감지용 annotations는 쓰지 않는다(실측).
- DB에는 쓰지 않는다.

## 에러/재시도 처리
| 상황 | 처리 |
|---|---|
| 연결 실패, 타임아웃, 401, 409, 429, 5xx | 일시적 오류. `status`를 바꾸지 않고 경고 로그, `OPERATOR_RETRY_S`초 뒤 재시도. 401은 개발 kubeconfig 토큰 만료 등 연결 설정 문제다 |
| 그 밖의 예상 밖 예외(응답 역직렬화 실패 등) | `status`를 바꾸지 않고 에러 로그(스택 포함), `OPERATOR_RETRY_S`초 뒤 재시도. 코드 버그일 수 있어 경고에 묻히지 않게 한다 |
| 네임스페이스 안 리소스 apply가 403·404, Quota 조회가 404 | 네임스페이스를 다시 조회한다. 없거나 `Terminating`이면 1단계 조회 뒤 누가 지운 경합이라 `Pending`. 메시지 문구(`being terminated`)에 기대지 않는다(`domain-workspace-crd`의 "문구 대신 조회" 원칙) |
| 위가 아닌 4xx(400, 403, 404, 422)로 조회·apply가 거절됨(네임스페이스 자체의 조회·apply 포함) | `Failed`(`apply_rejected`), 에러 로그에 리소스 종류·이름·쿠버네티스 메시지. 권한 설정 오류나 코드 버그라 운영자가 고쳐야 한다. 다음 주기에 다시 시도해 원인이 사라지면 회복한다 |
| `status` 쓰기 실패 | 상태를 쓰지 못했으므로 `OPERATOR_RETRY_S`초 뒤 재시도한다. 원인과 상관없이 에러 로그(스택 포함)를 남겨 권한 누락·스키마 위반 같은 설정 오류가 경고에 묻히지 않게 한다 |
| `Tenant`가 반영 중 지워짐(404) | 아무것도 하지 않는다 |
| Watch 끊김 | kopf가 다시 연결한다. 놓친 변경은 daemon의 주기 반영이 메운다 |
| 설정 환경 변수가 틀림 | operator 시작 실패(아래 "설정") |

- 재시도에 상한은 두지 않는다. 원인이 사라지면 회복해야 하기 때문이다.
- 쿠버네티스 클라이언트는 자동 재시도를 하지 않는다(`api-auth` spec "쿠버네티스 클라이언트"). 재시도는 daemon이 맡는다.

## 동시성·반복
| 상황 | 결과 |
|---|---|
| 같은 `Tenant`의 반영이 겹침 | 객체마다 daemon 하나라 겹치지 않는다(위 "트리거 조건"). 같은 apply를 두 번 해도 결과가 같다 |
| `Tenant` 여러 개가 동시에 생김 | 객체마다 따로 처리된다. 공유하는 쓰기 대상이 없다 |
| operator가 재시작됨 | kopf가 모든 `Tenant`를 다시 보고 daemon이 곧바로 반영한다 |
| operator 둘이 동시에 돎 | 같은 field manager로 같은 값을 apply하므로 결과는 같지만 로그와 재시도가 겹친다. 하나만 실행하는 것은 운영자가 지킨다(PRD 범위 제외) |
| 누가 Quota 값이나 리소스를 바꾸거나 지움 | 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`초)에 되돌린다. 네임스페이스를 지우면 그동안 `Pending`, 지워진 뒤 다시 만들고 `Ready` |

## 권한 (`deploy/rbac/operator.yaml`)
서비스 계정 `k8slab-system/k8slab-operator`, ClusterRole·ClusterRoleBinding `k8slab-operator`. 권한은 기능마다 그 기능이 쓰는 것만 더한다(`CLAUDE.md` "권한 분리").
| API 그룹 | 리소스 | 동사 | 이유 |
|---|---|---|---|
| `k8slab.io` | `tenants` | get, list, watch, patch | kopf watch, annotations·finalizer |
| `k8slab.io` | `tenants/status` | patch | 상태 쓰기 |
| `""` | `namespaces` | get, create, patch | server-side apply |
| `""` | `resourcequotas`, `limitranges` | get, create, patch | server-side apply, Quota 사용량 확인. `get`은 API용 Quota RoleBinding을 `bind` 없이 묶는 근거이기도 하다(빼면 `Tenant`가 `Ready`가 되지 않는다, `docs/028-api-quota/spec.md`) |
| `networking.k8s.io` | `networkpolicies` | get, create, patch | server-side apply |
| `rbac.authorization.k8s.io` | `rolebindings` | get, create, patch | server-side apply |
| `rbac.authorization.k8s.io` | `clusterroles` | bind(`k8slab-api-secret-reader`, `k8slab-operator-secret-manager`만) | 자기에게 없는 Secret 권한을 RoleBinding으로 주려면 필요하다(API용, operator 자신용. 뒤의 것은 `domain-workspace-notebook`) |

- 정확한 동사는 operator를 이 서비스 계정 토큰으로 실행하는 클러스터 테스트로 확정한다. 모자라면 그 테스트가 실패한다.
- 설치 스크립트(`deploy/k3d/install.sh`)가 `deploy/rbac/`를 통째로 apply하므로 함께 설치된다.

## 설정 (환경 변수)
operator 시작 때 읽고, 틀리면 시작하지 않는다.
| 이름 | 기본값 | 규칙 |
|---|---|---|
| `TENANT_QUOTA_CPU` | `2` | 쿠버네티스 수량(quantity), 0보다 큼 |
| `TENANT_QUOTA_MEMORY` | `4Gi` | 쿠버네티스 수량, 0보다 큼 |
| `TENANT_QUOTA_STORAGE` | `100Gi` | 쿠버네티스 수량, 0보다 큼 |
| `TENANT_QUOTA_PVC` | `10` | 1 이상의 정수 |
| `INGRESS_NAMESPACE` | `kube-system` | 네임스페이스 이름 |
| `INGRESS_POD_LABEL` | `app.kubernetes.io/name=traefik` | `키=값` 하나. 키와 값이 쿠버네티스 라벨 문법에 맞아야 한다(틀리면 모든 `Tenant`가 `apply_rejected`가 되므로 시작 때 막는다) |
| `OPERATOR_RECONCILE_INTERVAL_S` | `60` | 0보다 큰 숫자. 테스트는 짧게 둔다 |
| `OPERATOR_RETRY_S` | `2` | 0보다 큰 숫자 |
| `K8S_REQUEST_TIMEOUT_S` | `5` | `domain-workspace-crd`에서 정의 |

- Quota 값이 프리셋보다 작아도 막지 않는다. 그 프리셋의 workspace가 Quota에 막혀 `Failed`가 되는 것은 `component-operator-workspace`의 일이다.
- workspace 개수 10은 `CLAUDE.md` 고정 규칙이라 환경 변수로 두지 않는다.

## 의존 리소스
- **쿠버네티스 API**: `Tenant`(watch, status), Namespace, ResourceQuota, LimitRange, NetworkPolicy, RoleBinding.
- **코드**: `Tenant` 모델·저장소(`domain-workspace-crd`), 크기 프리셋(`SIZE_PRESETS`), 쿠버네티스 클라이언트(`core/k8s.py`).
- **설치**: `deploy/rbac/api.yaml`의 ClusterRole `k8slab-api-secret-reader`·`k8slab-api-quota-reader`, 서비스 계정 `k8slab-api`.
- **새 의존 패키지**: kopf.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-workspace` | `Tenant.status.phase`가 `Ready`일 때만 생성한다. `Ready`는 마지막 반영 때 Quota가 workspace 개수를 세는 것까지 확인했다는 뜻이다 |
| `api-workspace` | `Ready`가 낡았을 수 있다. `Ready`인데 생성이 네임스페이스 없음(404)이나 지워지는 중(403)으로 거절되면 400(준비 중)으로 응답한다 |
| `component-operator-workspace` | 같은 operator 프로세스와 kopf 설정에 handler를 더한다. 하위 리소스 권한은 `deploy/rbac/operator.yaml`에 더한다. `Tenant`가 없거나 `Ready`가 아닌 네임스페이스의 `Workspace`는 새로 렌더링하지 않는다(`domain-workspace-crd` 넘김 규칙). 이미 실행 중인 workspace를 `Tenant`가 `Failed`일 때 어떻게 둘지는 그 기능에서 정한다(권한 오류 하나로 모두 멈추지 않게) |
| `component-operator-workspace` | 네임스페이스에 Pod Security Admission(`restricted`) 라벨을 달지는 그 기능에서 정한다. `restricted`는 템플릿에 아직 없는 조건(seccompProfile 등)을 요구한다 |
| `component-operator-workspace` | NetworkPolicy가 같은 네임스페이스 Pod끼리도 막는다. 노트북에 붙는 사이드카나 Pod 간 통신이 필요해지면 정책을 고친다 |
| `domain-workspace-notebook` | Ingress로 들어오는 트래픽이 `INGRESS_NAMESPACE`·`INGRESS_POD_LABEL`과 맞는지 확인한다(k3s 기본 Traefik은 `kube-system`, `app.kubernetes.io/name=traefik`, 실측) |
| 배포 | operator Pod에 라벨 `app.kubernetes.io/name=k8slab-operator`를 붙이고 `k8slab-system`에 둔다. NetworkPolicy 클러스터 테스트도 이 라벨로 `k8slab-system`에 Pod를 만들므로, Deployment selector에는 라벨을 하나 더 넣어 남은 테스트 Pod를 ReplicaSet이 가져가지 않게 한다. VM 디스크에 맞춰 `TENANT_QUOTA_STORAGE`를 정한다. local-path 프로비저너는 PVC 용량을 강제하지 않는다 |

## 확인한 쿠버네티스·kopf 동작 (k3d, k3s v1.35.5, kopf 1.45.2)
- 객체별 daemon(타이머도 같다)이 있으면 kopf가 `kopf.zalando.org/KopfFinalizerMarker` finalizer를 붙인다(삭제 handler가 없어도). operator가 돌고 daemon이 기다리던 중일 때 `kubectl delete tenant`는 0.14초에 끝났다.
- daemon만 있으면 kopf는 진행 상태·마지막 처리 spec annotations를 쓰지 않는다. 타이머·변경 handler가 있으면 annotations 저장소 설정대로 `k8slab.io/kopf-managed`, `k8slab.io/last-handled`가 생긴다(타이머로 실측).
- operator 동작(관리자 권한, 로컬): 생성 0.23초 뒤 `Ready`, 네임스페이스를 지우면 `Pending` 뒤 다시 `Ready`(네임스페이스 정리 포함 15초), 손으로 바꾼 Quota 값은 다음 반영에 되돌아옴.
- 새 네임스페이스에 Quota를 만들면 0.1초 안에 `status.used`에 `count/workspaces.k8slab.io`가 생긴다(Quota 컨트롤러가 준비된 클러스터).
- `Terminating` 네임스페이스 안에 만들기는 403 `unable to create new content in namespace ... because it is being terminated`다. 네임스페이스 자체에 대한 server-side apply는 지워지는 중에도 성공한다.

## 확인 필요
- 없음

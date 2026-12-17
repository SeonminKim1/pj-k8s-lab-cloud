# PRD: component-operator-tenant

## 배경과 목적
가입하면 `Tenant` CR이 생기지만(`api-auth`), 그 유저의 네임스페이스와 한도를 만드는 곳이 없다. 이 기능이 없으면 `api-workspace`는 "`Tenant`가 `Ready`일 때만 생성"과 Quota 개수 제한을 지킬 수 없고, workspace를 둘 네임스페이스도 없다.

첫 operator 기능이므로 operator 프로세스의 엔트리포인트, 패키지 구조, 서비스 계정·권한도 여기서 정한다. 이후 `component-operator-workspace`·`component-metering`이 같은 프로세스에 handler를 더한다.

## 대상
- 유저: 직접 보이는 것은 없다. 가입 직후 workspace를 만들 수 있게 되는 시점이 이 기능에 달려 있다.
- 이후 기능을 만드는 쪽: 같은 operator 프로세스에 handler를 더하고, `Tenant`의 `Ready`를 workspace 생성 조건으로 쓴다.

## 하는 일

### 1. operator 프로세스
- kopf로 만든다. API와 별도 프로세스이고 하나만 실행한다(`CLAUDE.md` "operator 패턴").
- 이 기능에서는 개발 PC에서 kubeconfig로 실행한다. 컨테이너 이미지와 클러스터 안 Deployment는 로드맵 "배포"에서 만든다.
- operator 전용 서비스 계정과 권한을 `deploy/rbac/`에 두고 설치 스크립트가 함께 설치한다. 유저 네임스페이스는 가입할 때마다 생기므로 권한은 클러스터 전체(ClusterRole)로 준다. 이 기능에는 이 기능이 쓰는 권한만 넣고, 하위 리소스 권한은 그 기능에서 더한다.
- 로컬 실행에서는 개발자의 kubeconfig로 붙는다. 권한이 모자라지 않은지는 테스트가 이 서비스 계정의 토큰으로 operator를 실행해 확인한다.

### 2. `Tenant` 반영
`Tenant`가 생기거나 operator가 다시 시작하면, 그리고 주기적으로, 유저 네임스페이스 `user-{유저 ID}`와 그 안의 리소스를 멱등으로 만든다. 누가 손으로 바꾸거나 지워도 다음 주기에 원래대로 돌아간다.

| 리소스 | 내용 |
|---|---|
| Namespace | `user-{유저 ID}` |
| ResourceQuota | 유저당 동시 실행 한도: CPU 2, 메모리 4Gi(requests·limits 모두), 스토리지 합계 100Gi, PVC 10개. workspace 개수(`count/workspaces.k8slab.io`) 10개 |
| LimitRange | 컨테이너·PVC 크기의 기본값과 최대값. 크기 프리셋에서 만든다 |
| NetworkPolicy | 들어오는 트래픽은 Ingress 컨트롤러(Traefik)와 operator Pod에서 온 것만 받는다. 같은 네임스페이스 안 Pod끼리도 막는다. 나가는 트래픽은 막지 않는다 |
| RoleBinding | API 서비스 계정에 이 네임스페이스의 Secret `get`만 준다(노트북 토큰 조회용, `domain-workspace-crd`가 역할만 정의해 둠) |

- 모든 리소스에 `app.kubernetes.io/managed-by` 라벨과 `Tenant`의 ownerReferences를 붙인다.
- CPU·메모리·스토리지·PVC 한도는 operator 환경 변수로 바꿀 수 있고, 위 값이 기본값이다(모든 유저가 같다). workspace 개수 10은 `CLAUDE.md`의 고정 규칙이라 바꾸지 않는다.

### 3. `Tenant` 상태
- 상태 계산은 `CLAUDE.md` "유저·인증"의 `Tenant` 상태 규칙을 따른다(매번 다시 계산, 일시적 오류는 무시).
- 위 리소스가 모두 있고, Quota 컨트롤러가 workspace 개수를 세기 시작했을 때만 `Ready`다. 그 전에 workspace를 만들면 생성이 거절되기 때문이다(`domain-workspace-crd` 실측).
- 아직 준비 중이거나 네임스페이스가 지워지는 중이면 `Pending`이다. 누가 네임스페이스를 지우면 `Ready`에서 `Pending`으로 내려가고, 다시 만든 뒤 `Ready`로 돌아온다.
- 운영자가 고쳐야 풀리는 문제면 `Failed`와 고정 사유 코드다.
- `status.namespace`에 네임스페이스 이름을 쓴다.

## 규칙
`CLAUDE.md`의 "유저·인증"(`Tenant`), "멀티테넌시·제한", "operator 패턴", `docs/overview.md` "구현 방침"(kopf 진행 상태는 annotations, status는 스키마에 정의한 필드만)을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **Quota 기본값**: CPU 2, 메모리 4Gi로 정한다. 한 유저가 large 1개, medium 2개, small 4개까지 함께 켤 수 있다. 배포 VM(4코어·8GB)에서 시스템 몫을 빼면, 한도를 다 쓰는 유저는 동시에 1~2명이다.
- **스토리지 기본값**: 합계 100Gi다. 스토리지는 과금하지 않고 중지된 workspace도 차지하므로 총량을 묶는다. large(20Gi)만 쓰면 개수 한도 10보다 먼저 5개에서 막힌다. VM 디스크에 맞춘 조정은 배포에서 한다.
- **다른 주인이 있는 네임스페이스는 건드리지 않는다**: `user-{유저 ID}`가 이미 있는데 이 `Tenant`(uid)의 ownerReferences가 없으면 덮어쓰지 않고 `Failed`(사유 `namespace_conflict`)로 둔다.
- **operator 권한**은 `CLAUDE.md` "권한 분리"대로 클러스터 전체다.
- **`Tenant` 삭제**는 `CLAUDE.md`대로 네임스페이스째 지워진다. 객체별 반복 작업(daemon·타이머)을 쓰면 kopf가 `Tenant`에 자기 finalizer를 붙인다(실측). 그래서 operator가 꺼져 있는 동안의 `Tenant` 삭제는 operator가 돌아올 때까지 멈춘다. 손으로 지울 때만 일어나는 일이라 받아들인다.

## 완료 기준
**클러스터 테스트**(k3d, operator를 테스트 안에서 실행)로 다음을 확인한다.
- 테스트는 operator를 operator 서비스 계정의 토큰으로 실행한다. 그래서 아래 시나리오가 통과하면 권한이 모자라지 않다는 뜻이다.
- `Tenant`를 만들면 SPEC에서 정한 시간 안에 `Ready`가 되고, 다섯 리소스가 위 값으로 있다.
- 리소스 하나를 지우거나 한도를 바꾸면 다음 주기에 원래대로 돌아온다(테스트는 주기를 짧게 둔다).
- 네임스페이스를 지우면 지워지는 동안 `Pending`이고, 다시 만들어진 뒤 `Ready`로 돌아온다.
- 남의 것인 `user-{유저 ID}` 네임스페이스가 이미 있으면 `Failed`(`namespace_conflict`)이고, 그 네임스페이스를 바꾸지 않는다.
- NetworkPolicy:
  - 다른 네임스페이스의 Pod에서 유저 네임스페이스의 Pod로 가는 요청은 막힌다.
  - `kube-system`에서 Traefik 라벨을 단 Pod의 요청은 통과한다. 다른 네임스페이스에서 같은 라벨을 단 Pod는 막힌다.
  - operator 라벨을 단 `k8slab-system`의 Pod 요청은 통과한다(실제 operator Pod로 확인하는 것은 배포에서).
- API 서비스 계정이 유저 네임스페이스의 Secret은 `get`할 수 있고, `list`와 다른 네임스페이스의 Secret은 거절된다.
- operator 서비스 계정은 Pod 생성처럼 이 기능에 필요 없는 권한이 거절된다.

**단위 테스트**로 리소스 매니페스트(값, 라벨, ownerReferences)와 상태 계산을 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| `Workspace` reconcile, 하위 리소스, finalizer | `component-operator-workspace` |
| `Tenant`가 `Ready`인지 보고 workspace 생성을 거절하기 | `api-workspace` |
| operator 컨테이너 이미지, 클러스터 안 Deployment, VM 크기에 맞춘 한도 조정 | 배포 |
| operator 여러 개 실행(peering, 리더 선출). 로컬 operator와 테스트 operator를 함께 켜지 않는 것은 개발자가 지킨다 | 필요해질 때 |
| operator 서비스 계정의 하위 리소스 권한(Deployment·PVC·Secret 등) | `component-operator-workspace` |
| 유저별로 다른 한도(플랜) | 하지 않음(`CLAUDE.md`) |
| `Tenant` 삭제 때 사용 구간 닫기 | `component-metering` |
| operator 지표(`/metrics`) | `api-metrics` |

## 관련 문서
- `CLAUDE.md` "멀티테넌시·제한", "operator 패턴"
- `docs/008-domain-workspace-crd/spec.md` "다른 기능에 넘기는 규칙"(Quota 준비 뒤 `Ready`, RoleBinding용 `bind` 권한)
- 옛 설계 `archive/mongodb-operator-design` 브랜치의 `docs/008-component-operator-reconcile/spec.md` "유저 네임스페이스 리소스", "확인한 쿠버네티스 동작"(NetworkPolicy 실측)

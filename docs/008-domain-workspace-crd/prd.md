# PRD: domain-workspace-crd

## 배경과 목적
원하는 상태를 MongoDB에서 CRD로 옮긴다(`docs/design-notes.md` 1.2). 뒤의 기능(`api-auth` 수정, `component-operator-*`, `api-workspace`)은 모두 `Tenant`·`Workspace` CRD, API의 쿠버네티스 권한, CR을 다루는 코드를 전제로 한다. 이 기능에서 그 기반을 만들고, 개수 제한을 맡길 ResourceQuota `count/workspaces.k8slab.io`가 실제로 동시 생성을 막는지 k3d에서 확인한다.

## 대상
이후 기능을 만드는 쪽이 쓴다. 유저에게 직접 보이는 것은 없다.

## 하는 일

### 1. CRD
- API 그룹은 `k8slab.io`, kind는 `Tenant`·`Workspace`로 확정한다. 바꾸려면 CRD를 다시 만들어야 해 CR이 모두 사라진다. 버전은 `v1alpha1`이다(추정: 스키마가 아직 바뀔 수 있음).
- `Tenant`(클러스터 스코프, 이름 = 유저 ID)와 `Workspace`(네임스페이스 스코프)를 정의한다. 필드는 `docs/overview.md` 5장 "CRD" 초안을 SPEC에서 확정한다.
- `spec`은 OpenAPI 스키마로 검증하고, `status`는 서브리소스로 둔다.
- `kubectl get workspaces`에서 상태를 바로 볼 수 있게 출력 열을 둔다(추정).

### 2. 설치 스크립트와 API 권한
- k3d 클러스터에 CRD와 API용 서비스 계정·RBAC를 설치하는 스크립트를 만든다. 여러 번 실행해도 결과가 같다.
- API 서비스 계정은 `tenants`·`workspaces`만 다룬다. `status` 서브리소스는 쓰지 못한다(operator만 쓴다). Pod·Deployment 같은 하위 리소스와 Secret도 다루지 못한다.
- 노트북 토큰 Secret을 읽는 권한(`get`)은 역할로만 정의해 두고, 유저 네임스페이스에 묶는 RoleBinding은 `component-operator-tenant`가 만든다.
- 매니페스트와 스크립트는 루트 `deploy/`에 둔다(추정: backend·console 어디에도 속하지 않는 클러스터 설정).

### 3. CR 모델과 쿠버네티스 래퍼
- `Tenant`·`Workspace` CR을 코드에서 다루는 모델을 만든다(`spec`·`status`, 쿠버네티스 표기와 변환).
- API가 쓸 CR 조작(만들기·조회·목록·`spec` 변경·Foreground 삭제)을 래퍼 한 곳에 모은다. 쿠버네티스 에러(이미 있음, 없음, Quota 초과)는 래퍼가 내부 예외로 바꾼다.

### 4. 렌더러 입력을 Workspace로
- 템플릿 → 매니페스트 렌더러가 job 문서 대신 `Workspace` CR(이름, 네임스페이스, uid, `spec`)을 입력으로 받게 한다.
- 렌더러는 operator가 그대로 apply할 완성된 매니페스트를 만든다. 소유 CR의 ownerReferences(`blockOwnerDeletion: true`)도 렌더러가 넣는다(순수 함수라 단위 테스트로 확인할 수 있다).
- job API는 `api-workspace`에서 없앨 때까지 지금처럼 동작해야 한다. job 경로는 job ID를 uid 자리에 넣은 임시 입력을 만들어 렌더러를 부른다. 저장되는 매니페스트에 ownerReferences가 생기지만 응답에 나가지 않아 유저에게 보이는 변화는 없다.

## 규칙
`CLAUDE.md`의 "멀티테넌시·제한", "핵심 도메인 — workspace", "operator 패턴"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **Secret 읽기 권한**은 클러스터 전체에 주지 않는다. `component-operator-tenant`가 각 유저 네임스페이스에 API용 RoleBinding을 만든다. API가 뚫려도 `kube-system` 등 다른 네임스페이스의 Secret은 읽을 수 없다(`CLAUDE.md` "권한 분리"에 반영).
- **스키마 검증과 API 검증**은 `CLAUDE.md` "입력 검증"을 따른다. CRD 스키마가 코드의 값 목록과 어긋나지 않게 하는 방법은 PLAN에서 정한다.

## 완료 기준
**단위 테스트**로 다음을 확인한다.
- `Workspace` 입력으로 만든 매니페스트에 보안 기본값, 라벨, readinessProbe가 들어 있다.
- CR 모델이 쿠버네티스 표기(`desiredState` 등)와 서로 변환된다.
- 기존 job 단위·통합 테스트가 통과한다(매니페스트 내용을 보는 단언만 새 입력에 맞춘다).

**통합 테스트**(k3d)로 다음을 확인한다.
- 설치 스크립트를 두 번 실행해도 성공하고, 그 뒤 `kubectl get tenants,workspaces`가 동작한다.
- 잘못된 `spec`(없는 타입·크기·상태, 필수 필드 누락)은 API 서버가 거절한다.
- API 서비스 계정으로 `Workspace`는 만들 수 있고, `status` 변경, Pod·Deployment 생성, Secret 조회는 거절된다(Secret은 RoleBinding이 없는 이 기능 시점 기준).
- `count/workspaces.k8slab.io: N`인 네임스페이스에 동시에 N개보다 많이 만들면 N개만 성공하고, 나머지는 래퍼의 한도 초과 예외가 된다.
- 래퍼로 만들기·조회·목록·`spec` 변경·삭제가 되고, 이미 있음·없음이 내부 예외로 바뀐다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 가입 때 `Tenant` 생성 | `api-auth` 수정 |
| 네임스페이스·ResourceQuota·LimitRange·NetworkPolicy 생성, API용 Secret RoleBinding | `component-operator-tenant` |
| operator 서비스 계정·RBAC, operator 엔트리포인트 | `component-operator-tenant` |
| HTTP API를 CR 조작으로 바꾸기, MongoDB 제거, 정리 중 이름 판별 | `api-workspace` |
| reconcile, 상태 전이 계산, finalizer | `component-operator-workspace` |
| 접속 URL(Ingress), 노트북 토큰 Secret | `domain-workspace-notebook` |
| 운영 클러스터(엘리스 클라우드 k3s) 설치 | 배포 |
| CRD 버전 변환(conversion webhook) | 필요해질 때 |

## 관련 문서
- `CLAUDE.md` 서비스 요구사항 "멀티테넌시·제한", "핵심 도메인 — workspace", "operator 패턴"
- `docs/overview.md` 2장 핵심 결정, 3장 구현 방침, 5장 CRD
- `docs/design-notes.md` 1.2 MongoDB에서 CRD로
- `backend/CLAUDE.md` 고유 모듈(`k8s_names.py`, `job_templates.py`, `k8s_service.py`)

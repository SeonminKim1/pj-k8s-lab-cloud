# PRD: component-operator-workspace

## 배경과 목적
API는 `Workspace` CR을 만들고 지우지만(`api-workspace`), 그 CR을 클러스터에 반영하는 곳이 없다. 지금은 workspace를 만들어도 Pod가 뜨지 않고, 상태는 계속 `pending`이며, 지운 CR은 하위 리소스 정리를 기다릴 대상이 없다.

이 기능은 tenant operator와 같은 프로세스에 `Workspace` handler를 더해, CR마다 하위 리소스를 맞추고 관찰한 상태를 `status`에 쓰고, 삭제 때 하위 리소스가 모두 지워진 뒤에 CR이 사라지게 한다.

## 대상
- 유저: 만든 workspace가 실제로 뜨고, 목록·상세에서 `running`·`stopped`·`failed`와 실패 사유를 본다.
- 이후 기능: `api-workspace-lifecycle`(`desiredState` 변경), `domain-workspace-notebook`(Ingress·Secret 추가), `component-metering`(상태 전이에 맞춰 사용 구간 열기·닫기, finalizer에서 구간 닫기)이 이 reconcile에 기댄다.

## 하는 일

### 1. 하위 리소스 반영
- `Workspace`마다 렌더러(`build_manifests`)가 만든 매니페스트(지금은 PVC, Deployment, Service)를 server-side apply한다. operator에 타입 전용 분기를 넣지 않는다(`docs/overview.md` "교체 가능하게 둔 것").
- 중지·시작은 렌더러가 `desiredState`로 정한 Deployment `replicas`(0/1)를 apply하는 것으로 한다. `scale`은 따로 부르지 않는다(`domain-workspace-crd` 넘김 규칙).
- 누가 하위 리소스를 바꾸거나 지워도 다음 주기에 되돌린다. 반영 방식은 tenant operator와 같은 객체별 반복 작업(daemon)이다.

### 2. 상태 계산
- `status.phase`는 `desiredState`와 관찰 결과(Pod의 Ready, 실패 신호, apply 결과)로 매번 다시 계산한다(`CLAUDE.md` "핵심 도메인 — workspace"의 상태·전이 규칙).
- 실패하면 `status.reason`에 고정 코드를 쓴다. 쿠버네티스 메시지는 operator 로그에만 남긴다.

| 코드 | 뜻 |
|---|---|
| `quota_exceeded` | 유저당 한도(ResourceQuota)를 넘음 |
| `image_pull_failed` | 이미지를 받지 못함 |
| `crash_loop` | 컨테이너가 반복해서 죽음 |
| `unschedulable` | 배치될 노드가 없는 채로 오래 지남 |
| `invalid_manifest` | 클러스터가 매니페스트를 거절함 |
| `tenant_not_found` | 네임스페이스의 소유 `Tenant`가 없음. 유저 네임스페이스(`user-*`)가 아닌 곳도 여기에 든다 |

- 코드 값 목록은 코드 한 곳(`Tenant`의 `TenantReason`과 같은 방식)에서 정한다. CRD는 지금처럼 길이만 제한한다.
- 반영한 spec은 `status.observedGeneration`으로 알린다.

### 3. 삭제
- 이 operator의 finalizer를 `Workspace`에 붙인다. 삭제가 시작되면 operator가 하위 리소스를 지우고, 하나도 남지 않은 것을 확인한 뒤에 finalizer를 뗀다. API의 Foreground 삭제든 `kubectl delete`(Background)든 같다(`CLAUDE.md` "삭제").
- operator가 직접 지우는 이유: Background 삭제에서는 GC가 CR이 사라진 뒤에야 하위 리소스를 지운다. finalizer가 하위 리소스를 기다리기만 하면 서로 기다리다 멈춘다.
- 삭제는 `Tenant` 상태와 상관없이 진행한다. `Tenant`가 `Ready`가 아니거나 `tenant_not_found`여도 멈추는 것은 apply뿐이다. 그렇지 않으면 CR이 지워지지 않고 남는다.
- 사용 구간 닫기는 `component-metering`이 이 finalizer 처리에 더한다.

### 4. 유저 네임스페이스 보강과 권한
- 유저 네임스페이스에 Pod Security Admission `restricted`(enforce) 라벨을 단다(tenant 매니페스트 수정). 템플릿이 실수로 보안 기본값을 잃어도 API 서버가 Pod를 막는다.
- operator 서비스 계정에 이 기능이 쓰는 권한만 더한다: `workspaces`(watch·finalizer·status), PVC·Deployment·Service(apply·조회·삭제), Pod·ReplicaSet(관찰). 정확한 동사는 SPEC에서 정하고 클러스터 테스트로 확정한다.

## 규칙
`CLAUDE.md` "핵심 도메인 — workspace", "operator 패턴", "멀티테넌시·제한", `docs/009-component-operator-tenant/spec.md` "다른 기능에 넘기는 규칙"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **`Tenant`가 `Ready`가 아니면 apply를 멈추고 관찰만 한다**: 하위 리소스를 만들지도 바꾸지도 않고, phase는 관찰대로 계산한다(이미 돌고 있으면 `Running`). Quota가 없는 네임스페이스에 Pod를 만들지 않기 위해서다. 대가로 그동안 중지 요청이 반영되지 않아 과금이 이어진다. `Tenant` 장애는 운영 사고라 드물다고 보고 받아들인다.
- **`Tenant`가 없거나 유저 네임스페이스(`user-*`)가 아닌 곳의 `Workspace`**는 렌더링하지 않고 `Failed`(`tenant_not_found`)다(`domain-workspace-crd` 넘김 규칙).
- **Quota 여유를 미리 확인하지 않는다**: Pod 생성이 Quota에 거절되면 `Failed`(`quota_exceeded`)로 두고 회복은 쿠버네티스 재시도에 맡긴다. 한도가 풀린 뒤 몇 분 늦게 회복할 수 있다(`docs/design-notes.md` 1.4).
- **`Stopped`는 replicas 0 apply가 성공한 반영에서 정한다**: Pod가 종료 중이어도 기다리지 않는다. 종료 중인 Pod는 쓸 수 없으므로 과금 구간을 닫는 시각(`component-metering`)도 이 시점이 맞다.
- **실패 사유 코드는 위 표가 전부다**. 모르는 코드를 일반 실패 문구로 보여 주는 것은 콘솔(`ui-workspace-list`)에 넘긴다.
- **NetworkPolicy는 고치지 않는다**: 같은 네임스페이스 Pod끼리 막혀도 workspace는 Pod 하나이고, readinessProbe는 노드(kubelet)에서 오므로 영향이 없다(`component-operator-tenant` 넘김 규칙 확인).

## 완료 기준
**클러스터 테스트**(k3d, operator를 operator 서비스 계정 토큰으로 테스트 안에서 실행)로 다음을 확인한다.
- `Workspace`를 만들면 PVC·Deployment·Service가 생기고, Pod가 Ready가 된 뒤 `Running`이 된다.
- `desiredState`를 `Stopped`로 바꾸면 replicas 0과 `Stopped`, 다시 `Running`으로 바꾸면 `Running`이 된다. 리소스(PVC)는 남는다.
- 하위 리소스를 지우거나 replicas를 손으로 바꾸면 다음 주기에 되돌아온다.
- Quota를 넘는 workspace는 `Failed`(`quota_exceeded`)이고, 한도가 생기면 회복한다. 재시도 간격이 쌓이면 회복이 몇 분 걸리므로(`docs/design-notes.md` 1.4) 테스트의 대기 상한과 한도를 푸는 시점은 SPEC에서 정한다.
- API로 지우면(Foreground) 하위 리소스가 모두 지워진 뒤 CR이 사라지고, `kubectl`식 Background 삭제도 같다.
- `Tenant`가 `Ready`가 아니면 apply하지 않는다. `user-*`가 아닌 네임스페이스의 `Workspace`는 `Failed`(`tenant_not_found`)다.
- 노트북 Pod가 PSA `restricted` 네임스페이스에서 뜬다.

**단위 테스트**로 상태 계산(관찰 → phase·reason), `observedGeneration` 갱신, 일시적 오류에서 `status`를 바꾸지 않는 것, 처리 흐름을 가짜 객체로 확인한다. 이미지 받기 실패·반복 종료·배치 실패처럼 재현이 느리거나 비결정적인 신호는 단위 테스트로만 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| `desiredState`를 바꾸는 API | `api-workspace-lifecycle` |
| Ingress, 노트북 토큰 Secret, 접속 URL | `domain-workspace-notebook` |
| 사용 구간 열기·닫기(finalizer에서 닫기 포함) | `component-metering` |
| Quota 여유 사전 확인(재시도 간격 초기화) | 하지 않음(`docs/design-notes.md` 1.4) |
| 유휴 자동 중지 | `component-idle-stop` |
| operator 여러 개 실행, 지표(`/metrics`), 대량 생성 부하 측정 | 필요해질 때, Tier 2 |
| operator 컨테이너 이미지·클러스터 안 Deployment | 배포 |

## 관련 문서
- `CLAUDE.md` "핵심 도메인 — workspace", "operator 패턴"
- `docs/009-component-operator-tenant/spec.md` "트리거 조건", "다른 기능에 넘기는 규칙"
- `docs/008-domain-workspace-crd/spec.md`, `docs/010-api-workspace/spec.md` "다른 기능에 넘기는 규칙"
- 옛 설계 `archive/mongodb-operator-design` 브랜치의 `docs/008-component-operator-reconcile/spec.md` "상태 계산", "확인한 쿠버네티스 동작"

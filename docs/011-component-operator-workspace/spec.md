# Component: operator — Workspace

## 역할
`Workspace` CR마다 렌더러가 만든 하위 리소스를 맞추고, 관찰한 상태를 `Workspace.status`에 쓴다. 삭제가 시작되면 하위 리소스를 지우고 모두 사라진 뒤에 CR이 사라지게 한다.

## 실행 방식
- `component-operator-tenant`와 같은 kopf 프로세스·설정(`docs/009-component-operator-tenant/spec.md` "실행 방식", "kopf 설정")에 handler를 더한다. 모든 네임스페이스의 `Workspace`를 본다.
- handler는 셋이다.

| handler | 하는 일 |
|---|---|
| daemon(객체별 반복 작업) | 반영 한 번 → 기다림을 반복한다(아래 "트리거 조건") |
| event(Watch 이벤트마다) | spec이 바뀌었으면 기다리던 daemon을 깨운다. 그 밖에는 아무것도 하지 않는다 |
| delete | 삭제가 시작되면 하위 리소스를 지우고, 모두 사라질 때까지 기다린 뒤 끝난다(아래 "삭제 흐름") |

- 반영은 daemon 하나만 한다. 같은 객체의 반영이 겹치지 않는다(tenant와 같은 이유).
- event handler는 kopf 진행 상태(annotations)를 쓰지 않는 가벼운 handler다. daemon을 깨우는 신호는 kopf의 객체별 memo에 둔다. 같은 객체의 handler는 같은 memo를 받는다(kopf 1.45 소스 확인).
- kopf는 daemon이나 delete handler가 있는 객체에 자기 finalizer(`kopf.zalando.org/KopfFinalizerMarker`)를 붙이고, delete handler가 성공하고 daemon이 끝난 뒤에 뗀다(kopf 1.45 소스, `component-operator-tenant` 실측). 이것이 PRD의 "이 operator의 finalizer"다.

## 트리거 조건
| 시점 | 동작 |
|---|---|
| kopf가 `Workspace`를 처음 볼 때(생성, operator 시작) | daemon이 시작되어 곧바로 한 번 반영한다 |
| spec이 바뀜(`metadata.generation` ≠ `status.observedGeneration`) | event handler가 daemon을 깨워 바로 반영한다. 중지·시작 요청이 다음 주기까지 기다리지 않게 한다 |
| 결과가 `Pending`, 일시적 오류, 예상 밖 예외 | `OPERATOR_RETRY_S`초 뒤 다시 반영한다. Pod가 Ready가 되는 시점을 이 간격으로 알아챈다 |
| 결과가 `Running`·`Stopped`·`Failed` | `OPERATOR_RECONCILE_INTERVAL_S`초 뒤 다시 반영한다. 바뀐 리소스를 되돌리고, Ready를 잃었는지·회복했는지 본다 |
| 삭제가 시작됨 | kopf가 daemon에 멈추라고 알리고, delete handler를 부른다 |

- 깨우는 조건이 generation 비교라서, 보통은 자기가 쓴 `status` 때문에 생긴 이벤트로 깨우지 않는다. 예외는 `Tenant`가 `Ready`가 아니어서 `observedGeneration`을 올리지 못한 동안이다. 이때는 자기 status 쓰기나 kopf annotations 변경에도 깨어난다. 값이 같으면 쓰지 않으므로 반복이 이어지지는 않는다.
- 관찰은 반영 주기마다 Pod·ReplicaSet을 조회해서 한다. Pod·ReplicaSet은 watch하지 않는다. 그래서 `Running`에서 Ready를 잃은 것은 최대 `OPERATOR_RECONCILE_INTERVAL_S`초 늦게 안다.

## 처리 흐름 (반영 한 번)
0. **body 스냅샷**: kopf는 daemon의 body를 이벤트마다 제자리에서 바꾼다. 반영 한 번은 시작할 때 복사한 body 하나로 한다. `observedGeneration`에 쓰는 generation과 apply한 spec이 어긋나지 않게 하기 위해서다.
1. **지워지는 중이면 끝낸다**: `deletionTimestamp`가 있으면 아무것도 하지 않는다(삭제는 delete handler).
2. **`Tenant` 확인**: 네임스페이스가 `user-{유저 ID}` 형식이 아니거나 그 유저의 `Tenant`가 없으면 `Failed`(`tenant_not_found`)로 쓰고 끝낸다. 하위 리소스는 만들지도 지우지도 않는다.
3. **apply**: `Tenant`가 `Ready`일 때만 렌더러(`build_manifests`)의 매니페스트를 순서대로(PVC → Deployment → Service) server-side apply한다. 하나가 거절되면 뒤의 것은 apply하지 않는다. `Ready`가 아니면 이 단계를 건너뛴다(PRD 규칙: 관찰만).
   - **중지 예외**: `desiredState=Stopped`(렌더러 replicas 0)인데 Deployment를 apply하지 못했으면 Deployment만 따로 apply한다. 중지는 자원을 풀기만 하므로 앞 리소스 거절(예: 프리셋을 바꿔 PVC 재apply가 거절됨)이나 `Tenant` 상태 때문에 막히면 안 된다(그동안 Pod가 계속 돌고 과금된다). `Tenant`가 `Ready`가 아니면 이미 있는 Deployment가 Pod를 돌리고 있을 때만 한다(새로 만들지 않는다). 이 apply의 거절은 status에 싣지 않고 경고 로그만 남긴다(운영 문제인 거절은 올린다). 성공하면 실효 replicas는 0이다.
4. **관찰**: workspace 라벨(`k8slab.io/workspace=<이름>`)로 Pod와 ReplicaSet을 조회하고, Deployment를 읽는다.
5. **상태 계산**: 아래 "상태 계산" 표로 `phase`·`reason`을 정한다(순수 함수).
6. **기록**: `phase`·`reason`·`observedGeneration` 중 하나라도 지금 `status`와 다를 때만 status 서브리소스에 쓴다.

### `observedGeneration`
- 3단계 apply를 시도한 반영(성공이든 거절이든)과 2단계 `tenant_not_found`에서는 이번에 읽은 `metadata.generation`을 쓴다.
- apply를 건너뛴 반영(`Tenant`가 `Ready`가 아님)에서는 이전 값을 그대로 둔다. spec을 아직 반영하지 못했기 때문이다. 중지 예외로 Deployment만 apply한 경우도 같다(나머지 spec은 반영하지 못했다).

## 상태 계산
위에서부터 처음 맞는 행을 고른다. 매번 이전 값과 상관없이 다시 계산한다.

| # | 조건 | `phase` | `reason` |
|---|---|---|---|
| 1 | 소유 `Tenant`가 없거나 유저 네임스페이스가 아님 | `Failed` | `tenant_not_found` |
| 2 | apply가 거절됨(아래 "apply 거절") | `Failed` | 거절 사유 |
| 3 | 실효 replicas가 0 | `Stopped` | 없음 |
| 4 | 종료 중이 아닌 Pod 중 Ready인 것이 있음 | `Running` | 없음 |
| 5 | 실패 신호가 있음(아래 "Pod 실패 신호") | `Failed` | 신호의 사유 |
| 6 | 그 밖(Deployment가 아직 없음, 생성·시작 중, Ready를 잃음) | `Pending` | 없음 |

- **실효 replicas**: apply가 성공한 반영이면 렌더러가 넣은 값(`desiredState`)이다. apply를 건너뛴 반영이면 클러스터 Deployment의 `spec.replicas`이고, Deployment가 없으면 값이 없다(3행에 해당하지 않는다).
- 3행: `Stopped`는 replicas 0 apply가 성공한 반영에서 정한다. Pod가 종료 중이어도 기다리지 않는다(PRD).
- 4행이 5행보다 먼저다. Ready Pod가 있으면 유저가 쓸 수 있으므로 `Running`이다.
- **종료 중**: Pod `metadata.deletionTimestamp`가 있음. **Ready**: Pod 조건 `Ready=True`.
- `reason`은 `Failed`일 때만 쓰고 그 밖에는 지운다.

### 실패 사유 코드
값 목록은 코드 한 곳(`WorkspaceReason`)에 두고, CRD는 지금처럼 길이(64자)만 제한한다(`TenantReason`과 같은 방식).

| 코드 | 뜻 | 나오는 곳 |
|---|---|---|
| `quota_exceeded` | 유저당 한도(ResourceQuota)를 넘음 | apply 거절, ReplicaSet 조건 |
| `image_pull_failed` | 이미지를 받지 못함 | 컨테이너 대기 사유 |
| `crash_loop` | 컨테이너가 반복해서 죽음 | 컨테이너 대기 사유 |
| `unschedulable` | 배치될 노드가 없는 채로 오래 지남 | Pod 조건 |
| `invalid_manifest` | 클러스터가 매니페스트·Pod를 거절함(LimitRange·PSA 위반 포함) | apply 거절, ReplicaSet 조건, 컨테이너 대기 사유 |
| `tenant_not_found` | 네임스페이스의 소유 `Tenant`가 없음. 유저 네임스페이스가 아닌 곳도 여기에 든다 | 처리 흐름 2단계 |

### apply 거절
| 쿠버네티스 응답 | 처리 |
|---|---|
| 403, 메시지에 `exceeded quota` | `Failed`(`quota_exceeded`) |
| 400, 422 | `Failed`(`invalid_manifest`) |
| 403, 메시지에 `status unknown for quota` | 일시적 오류(Quota 컨트롤러 준비 전, `domain-workspace-crd` 실측) |
| 그 밖의 403, 404 | 유저 탓이 아니다(권한 설정 오류, 네임스페이스가 사라지는 경합). `status`를 바꾸지 않고 에러 로그, `OPERATOR_RETRY_S`초 뒤 재시도 |

- 403을 메시지로 가르는 것은 저장소(`workspace_repository.py`)와 같은 방식이다. 하위 리소스 쪽 변환은 `k8s_service.py`에서만 한다.
- Quota를 넘는 PVC는 apply가 거절된다. 이미 있는 PVC를 다시 apply하는 것은 Quota 검사를 받지 않는다(크기가 같으면).

### Pod 실패 신호
종료 중이 아닌 Pod와, `spec.replicas`가 1 이상인 ReplicaSet에서 본다. 여러 개면 표의 위쪽이 이긴다. 옛 설계(`archive/mongodb-operator-design`의 008 SPEC)의 실측을 그대로 쓴다.

| 신호 | `reason` |
|---|---|
| ReplicaSet 조건 `ReplicaFailure=True`, 메시지에 `exceeded quota` | `quota_exceeded` |
| ReplicaSet 조건 `ReplicaFailure=True`, 그 밖의 메시지(LimitRange·PSA 위반 등). 단 `status unknown for quota`는 일시적이라 신호가 아니다 | `invalid_manifest` |
| 컨테이너 대기 사유 `ErrImagePull`, `ImagePullBackOff`, `InvalidImageName` | `image_pull_failed` |
| 컨테이너 대기 사유 `CrashLoopBackOff` | `crash_loop` |
| 컨테이너 대기 사유 `CreateContainerConfigError`, `CreateContainerError` | `invalid_manifest` |
| Pod 조건 `PodScheduled=False`, 사유 `Unschedulable`, 그 조건의 전환 시각부터 `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S` 이상 지남 | `unschedulable` |

- Quota 초과로 Pod를 못 만들면 Pod가 없으므로 ReplicaSet 조건으로 본다. Deployment의 같은 조건은 옛 ReplicaSet 메시지가 남을 수 있어 쓰지 않는다(옛 설계 실측).
- 한도가 풀리면 ReplicaSet이 Pod를 만들고 조건이 사라져 회복한다. 실패가 오래 쌓였으면 몇 분 걸린다(`docs/design-notes.md` 1.4).
- `unschedulable`의 경과 시간은 주입한 `Clock`으로 잰다.
- **이유 없이 `Pending`에 머무는 경우**: 컨테이너는 도는데 readiness가 끝내 통과하지 못할 때다. 이미지가 서버 고정이라 생기기 어렵다고 보고 실패 신호로 두지 않는다.

## 삭제 흐름 (delete handler)
API의 Foreground 삭제든 `kubectl delete`(Background)든 같은 흐름이다. `Tenant` 상태와 상관없이 진행한다.
1. 렌더러의 매니페스트(지금은 PVC, Deployment, Service)마다 같은 종류·이름의 리소스를 조회한다. 없거나(404) ownerReferences에 이 CR의 uid가 없으면 **이 CR의 것이 아니므로** 넘어간다.
2. 이 CR의 것이면 지운다. 전파 정책은 Foreground이고, 그 리소스의 uid를 precondition으로 건다(조회와 삭제 사이에 같은 이름의 다른 리소스로 바뀌었으면 지우지 않는다). 404·409(precondition 불일치)는 넘어간다.
3. 이 CR의 것이 하나라도 남아 있었으면 `OPERATOR_RETRY_S`초 기다린 뒤 1단계부터 다시 한다.
4. 모두 없으면 handler가 끝나고, kopf가 finalizer를 뗀다.
- 예외(`domain-workspace-notebook`): 토큰 Secret의 조회가 403이면(operator의 Secret 권한은 유저 네임스페이스 RoleBinding에만 있다) 그 Secret은 기다리지 않는다. 남아 있으면 CR이 사라진 뒤 GC가 지운다.

- **소유한 것만 지우는 이유**: `tenant_not_found`인 CR(예: `default` 네임스페이스에 손으로 만든 CR)에도 finalizer가 붙는다. 이름만 보고 지우면 그 네임스페이스에 원래 있던 같은 이름의 리소스를 지운다. "남아 있음" 판정도 같은 기준이라 남의 리소스 때문에 CR이 지워지지 않고 남지 않는다.

- **Foreground로 지우는 이유**: Deployment는 ReplicaSet·Pod가 다 지워진 뒤에 사라진다. PVC는 쓰는 Pod가 있으면 `pvc-protection` finalizer로 남는다. 그래서 렌더러 리소스 셋이 사라졌다면 Pod도 남지 않았다는 뜻이다. Pod를 따로 조회하지 않는다.
- **daemon과 겹치지 않는 이유와 안전망**: kopf는 삭제가 시작되면 먼저 daemon에 멈추라고 알리고, 반영 중이던 daemon이 끝나기를 `instant_exit_timeout`(요청 타임아웃 × 10초)까지 기다린 뒤 delete handler를 부른다(kopf 1.45 `processing.py`·`daemons.py`). 반영 한 번이 이 시간을 넘길 때만 apply와 삭제가 겹칠 수 있다. 그때는 1단계부터 반복하는 것이 안전망이다.
- **렌더러로 대상을 정한다**: 지울 리소스 목록도 렌더러에서 나온다. operator에 타입 전용 분기를 두지 않는다. 지워지는 CR의 spec(`type`·`size`)은 바뀌지 않으므로(CRD 규칙) 만든 것과 같은 목록이다.
- 사용 구간 닫기는 `component-metering`이 이 handler 앞부분에 더한다.
- 렌더러가 옛 CR을 렌더링하지 못하면(예: 타입을 없앰) 삭제가 멈춘다. 렌더러를 바꿀 때 남아 있는 CR을 렌더링할 수 있게 유지한다. 지금은 타입이 하나라 대안(라벨로 찾아 지우기)은 두지 않는다.
- operator가 꺼져 있는 동안의 삭제는 operator가 돌아올 때까지 멈춘다. kopf가 finalizer가 있는 객체의 delete handler를 다시 부른다.
- operator가 한 번도 보지 못한 CR(finalizer 없음)은 쿠버네티스가 바로 지운다. 하위 리소스도 만든 적이 없다.

## 유저 네임스페이스 보강
`tenant_manifests.py`의 Namespace에 라벨 `pod-security.kubernetes.io/enforce: restricted`를 더한다.
- 버전 라벨(`enforce-version`)은 달지 않는다. 클러스터 버전의 기준을 쓴다.
- 노트북 템플릿은 이미 `restricted` 조건을 갖췄다(`runAsNonRoot`, `seccompProfile: RuntimeDefault`, `allowPrivilegeEscalation: false`, capabilities drop ALL, PVC 볼륨). 클러스터 테스트에서 노트북 Pod가 뜨는 것으로 확인한다.
- 위반 Pod는 ReplicaSet이 만들지 못하고 조건 `ReplicaFailure`로 나타나므로 `invalid_manifest`가 된다.
- 이미 있는 네임스페이스는 다음 `Tenant` 반영에 라벨이 붙는다. 이미 도는 Pod는 쫓겨나지 않는다(PSA는 생성 때만 검사).

## 상태 변경(Side effect)
- **쿠버네티스 하위 리소스**: 렌더러의 매니페스트를 server-side apply한다(field manager `k8slab-operator`, `force=True`). server-side apply는 `fieldValidation` 값과 상관없이 스키마에 없는 필드를 500(`failed to create typed patch object`)으로 거절한다(실측). 이 500은 일시적 오류로 분류되어 경고 로그와 재시도가 되므로, 매니페스트는 렌더러 단위 테스트로 지킨다. 손으로 바꾼 값은 되돌아오고 손으로 더한 필드는 남는다. 삭제 흐름에서만 지운다.
- **`Workspace.status`**: `phase`, `reason`, `observedGeneration`을 status 서브리소스에 merge patch로 쓴다(값이 바뀔 때만).
- **`Workspace.metadata`**: kopf가 finalizer와 delete handler 진행 상태 annotations(접두사 `k8slab.io`)를 쓴다.
- **유저 네임스페이스**: PSA 라벨(위).
- DB에는 쓰지 않는다.

## 에러/재시도 처리
| 상황 | 처리 |
|---|---|
| 연결 실패, 타임아웃, 401, 409, 429, 5xx, `status unknown for quota` | 일시적 오류. `status`를 바꾸지 않고 경고 로그, `OPERATOR_RETRY_S`초 뒤 재시도 |
| apply 거절(위 표의 `Failed` 행) | `Failed`와 사유. 에러가 아닌 경고 로그(유저 입력·한도 문제다). 다음 반영에서 다시 apply하므로 원인이 사라지면 회복한다 |
| 그 밖의 403·404 거절, 예상 밖 예외, `status` 쓰기 실패 | `status`를 바꾸지 않고 에러 로그(스택 포함), `OPERATOR_RETRY_S`초 뒤 재시도 |
| `Workspace`가 반영 중 지워짐(status 쓰기 404) | 아무것도 하지 않는다 |
| 삭제 흐름에서 일시적 오류·거절 | 경고(일시적)나 에러(거절) 로그, `OPERATOR_RETRY_S`초 뒤 그 흐름을 처음부터 다시 한다. finalizer는 남는다 |
| `Tenant` 조회 실패 | 일시적이면 위 첫 행, 그 밖이면 셋째 행 |
| Watch 끊김 | kopf가 다시 연결한다. 놓친 변경은 daemon의 주기 반영이 메운다 |

- 재시도에 상한은 두지 않는다.
- 쿠버네티스 클라이언트는 자동 재시도를 하지 않는다. 재시도는 daemon과 delete handler가 맡는다.
- delete handler는 kopf `TemporaryError`를 쓰지 않고 handler 안에서 기다린다. `TemporaryError`는 정상적인 기다림도 에러 로그로 남긴다(`component-operator-tenant` 7.1과 같은 이유).

## 동시성·반복
| 상황 | 결과 |
|---|---|
| 같은 `Workspace`의 반영이 겹침 | 객체마다 daemon 하나라 겹치지 않는다. event handler는 깨우기만 한다 |
| spec 변경이 반영 중에 들어옴 | 깨우기 신호가 남아 있어 반영이 끝나자마자 다시 반영한다 |
| 반영 중 삭제가 시작됨 | kopf가 daemon이 끝나기를 기다린 뒤 delete handler를 부른다. 반영이 `instant_exit_timeout`을 넘겨 겹치더라도 삭제 흐름이 지우기를 반복하므로 결국 사라진다 |
| workspace 여러 개가 같은 Quota 여유를 두고 함께 시작 | 하나만 Pod를 만들고 나머지는 `quota_exceeded`다. 누가 이기는지는 정하지 않는다 |
| operator가 재시작됨 | kopf가 모든 `Workspace`를 다시 보고 daemon이 곧바로 반영한다. 삭제 중이던 것은 delete handler가 다시 돈다 |
| 같은 반영을 여러 번 함 | apply·상태 계산·기록 모두 같은 결과다. 값이 같으면 `status`를 쓰지 않는다 |

## 권한 (`deploy/rbac/operator.yaml`에 더함)
| API 그룹 | 리소스 | 동사 | 이유 |
|---|---|---|---|
| `k8slab.io` | `workspaces` | get, list, watch, patch | kopf watch, finalizer·annotations |
| `k8slab.io` | `workspaces/status` | patch | 상태 쓰기 |
| `""` | `persistentvolumeclaims`, `services` | get, create, patch, delete | server-side apply, 삭제 흐름(소유 확인 조회) |
| `apps` | `deployments` | get, create, patch, delete | server-side apply, 관찰, 삭제 흐름 |
| `""` | `pods` | list | 관찰 |
| `apps` | `replicasets` | list | 관찰 |

- `tenants` get은 이미 있다. Pod 생성 권한은 주지 않는다(Pod는 ReplicaSet 컨트롤러가 만든다).
- `blockOwnerDeletion: true`를 단 리소스를 만들 때 클러스터에 따라 `workspaces/finalizers` update가 필요할 수 있다(OwnerReferencesPermissionEnforcement). 클러스터 테스트에서 거절되면 더한다.
- 정확한 동사는 operator를 이 서비스 계정 토큰으로 실행하는 클러스터 테스트로 확정한다.

## 설정 (환경 변수)
| 이름 | 기본값 | 규칙 |
|---|---|---|
| `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S` | `300` | 0보다 큰 숫자. 배치 실패를 `unschedulable`로 보기까지의 시간 |

- 주기(`OPERATOR_RECONCILE_INTERVAL_S`, `OPERATOR_RETRY_S`)와 요청 타임아웃은 tenant와 같은 값을 쓴다.

## 시간 상한 (클러스터 테스트 기준)
| 상황 | 상한 | 근거 |
|---|---|---|
| 생성 → `Running` | 180초 | 노트북 이미지를 처음 받는 시간을 포함한다. 이미 받았으면 수십 초 |
| `desiredState` 변경 → 반영(`Stopped`·replicas 0) | 10초 | event handler가 깨운다. 테스트는 주기를 이보다 길게 둬서 깨우기를 확인한다 |
| 삭제 → CR이 사라짐 | 60초 | Pod 종료 유예(30초)와 PVC 정리 |
| Quota 초과 → 여유가 생기면 `Running` | 120초 | `Failed`를 확인한 직후 여유를 만들어 재시도 간격이 짧을 때 확인한다(1.4의 실측 129초는 실패가 3분 쌓인 경우) |

**workspace 클러스터 테스트의 operator 설정**: Quota 값을 손으로 바꾸면 tenant daemon이 되돌리므로, 한도는 operator 환경 변수로 작게 준다(`TENANT_QUOTA_CPU=500m`: small 하나만 들어간다). 여유는 먼저 만든 workspace를 지워서 만든다. 주기는 `OPERATOR_RECONCILE_INTERVAL_S=20`, `OPERATOR_RETRY_S=0.5`로 둔다. 20초는 깨우기 상한(10초)보다 길어 깨우기를 가려낸다. 주기 반영을 기다리는 시나리오(손으로 바꾼 리소스 되돌림, `Failed` 회복)는 주기 3초로 다른 모듈(`test_operator_workspace_resync.py`)에서 돈다(테스트 시간 단축, 2026-12-18). tenant 테스트와 operator 설정이 다르므로 operator 프로세스를 모듈마다 따로 띄운다.

## 의존 리소스
- **쿠버네티스 API**: `Workspace`(watch, status, finalizer), `Tenant`(get), PVC·Deployment·Service(apply·get·delete), Pod·ReplicaSet(list), Namespace(라벨, tenant 반영).
- **코드**: `Workspace` 모델·저장소(`status` 쓰기를 더함), `Tenant` 저장소, 렌더러(`workspace_templates.py`), `k8s_service.py`(kind·조회·삭제를 더함), `core/clock.py`, `core/k8s.py`.
- **새 의존 패키지**: 없음.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-workspace-lifecycle` | `desiredState`만 바꾼다. 반영은 몇 초 안이고, `status.observedGeneration`이 `metadata.generation`에 닿으면 반영된 것이다. 이미 `Stopped`인데 다시 중지해도 generation이 오르지 않는다(값이 같으면 spec이 바뀌지 않는다) |
| `component-metering` | 구간은 `phase`가 `Running`이 될 때 열고 다른 값이 될 때 닫는다. operator가 전이를 알아채는 지연은 전이마다 다르다: `Running`이 됨은 최대 `OPERATOR_RETRY_S`, Ready를 잃음은 최대 `OPERATOR_RECONCILE_INTERVAL_S`, 유저 중지는 깨우기로 몇 초 안. 정확한 시각이 필요하면 Pod 조건의 전환 시각을 쓸지 그 기능에서 정한다. 삭제 때 구간 닫기는 delete handler 앞부분에 더한다 |
| `domain-workspace-notebook`(이행함) | Ingress·Secret을 렌더러에 더하면 apply·삭제 흐름이 그대로 다룬다. `k8s_service.py`의 kind 표 셋(`_patchers`·`_readers`·`_deleters`)과 `deploy/rbac/operator.yaml`에 그 kind를 더한다. Secret 매니페스트는 PSA와 무관하다 |
| `ui-workspace-list` | `reason` 코드를 문구로 바꿔 보여 준다. 모르는 코드는 일반 실패 문구다 |
| 배포 | 노트북 이미지(약 1GB)를 노드에 미리 받아 두면 첫 생성이 빨라진다. `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`는 VM 크기에 맞춰 정한다 |

## 확인 필요
- 없음

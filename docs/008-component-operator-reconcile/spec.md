# Component: operator reconcile

## 역할
삭제되지 않은 job을 클러스터에 반영하고, 관찰한 상태를 job 문서의 `status`·`reason`에 기록한다. job마다 유저 네임스페이스와 그 안의 한도·격리 리소스를 먼저 맞춘다.

## 실행 방식
- **구동 위치**: API와 다른 별도 프로세스다. 하나만 띄운다. 스택 파일의 "컴포넌트 구동 위치"(FastAPI lifespan) 대신 `CLAUDE.md` "operator 패턴"을 따른다.
- **상시 실행**이다. 아래 세 감지 경로와 작업 큐 하나로 돈다.

| 경로 | 주기·조건 | 큐에 넣는 것 |
|---|---|---|
| DB 폴링 | `OPERATOR_POLL_INTERVAL_SECONDS`(기본 2초)마다 | `updated_at`이 기준 시각 이후인 job |
| 클러스터 Watch | 라벨 `app.kubernetes.io/managed-by=k8s-lab-operator`인 Pod·ReplicaSet·ResourceQuota의 모든 이벤트(전체 네임스페이스). ReplicaSet은 Pod 템플릿 라벨을 물려받는다 | Pod·ReplicaSet은 `job-id` 라벨의 job. ResourceQuota는 그 네임스페이스 유저의 삭제되지 않은 job 전체(최대 10개, 한도 보류를 바로 풀기 위해) |
| resync | 시작할 때 한 번, 이후 `OPERATOR_RESYNC_INTERVAL_SECONDS`(기본 30초)마다 | 삭제되지 않은 job 전체 |

- **작업 큐**는 job ID 단위로 중복을 없앤다. 처리 중인 job이 다시 들어오면 끝난 뒤 한 번 더 처리한다.
- **처리는 한 번에 job 하나**(작업자 하나)다. 같은 job을 동시에 맞추는 일이 없다. 처리량은 Tier 2 부하 측정에서 다시 본다.

### DB 폴링의 기준 시각
- 기준 시각은 DB에 저장된 `updated_at` 값으로만 정한다. operator 프로세스의 시계와 API 시계가 달라도 영향이 없다.
- 시작할 때: DB에 있는 가장 큰 `updated_at`. 문서가 없으면 아주 이른 시각(epoch)이다. 시작 resync가 그 이전 변경을 맡는다.
- 매 폴링: `updated_at > 기준 시각 - 5초`인 job을 읽고(삭제 여부 상관없음), 읽은 값 중 가장 큰 `updated_at`으로 기준 시각을 올린다.
- 5초를 겹쳐 읽는 이유: API 프로세스 사이의 시계 차이나 늦게 커밋된 쓰기를 놓치지 않기 위해서다.
- 겹쳐 읽은 job 중 `(ID, updated_at)`이 이미 큐에 넣었던 값과 같으면 다시 넣지 않는다. 그렇지 않으면 마지막으로 바뀐 job이 폴링마다 다시 처리된다. 기억하는 값은 겹침 구간 안의 것만 둔다.
- 그래도 놓친 변경은 resync가 맞춘다.

## 처리 흐름 (job 하나)
1. **job 읽기**: ID로 문서를 읽는다. 없거나 `is_deleted=true`면 아무것도 하지 않는다(정리는 `component-operator-cleanup`).
2. **유저 네임스페이스 준비**: 아래 "유저 네임스페이스 리소스"를 server-side apply한다. 준비를 마친 네임스페이스를 프로세스 안에 기억해 두고 다시 하지 않는다. 준비가 실패하면 기억하지 않는다. resync를 시작할 때 기억을 비워 모두 다시 맞춘다(누가 고쳐도 resync 주기 안에 되돌린다).
3. **이름 충돌 확인**: `resources`의 리소스마다 같은 종류·이름의 리소스를 읽는다. 없으면(404) 충돌이 아니다. 하나라도 `job-id` 라벨이 이 job ID와 다르면(라벨이 없어도) **apply를 미룬다**. 4~5단계를 건너뛴다.
4. **관찰**: 이 job의 Pod와 ReplicaSet(둘 다 라벨 `job-id`)을 읽는다. `desired_state=running`이고 살아 있는 Pod가 없으면 유저 네임스페이스의 `user-quota`도 읽는다.
5. **replicas 결정과 apply**: 아래 "replicas 결정"으로 Deployment의 replicas를 정하고, `resources`를 저장된 순서(PVC → Deployment → Service)대로 server-side apply한다.
   - Deployment의 `spec.replicas`는 저장값 대신 이 결정값을 쓴다.
   - field manager는 `k8s-lab-operator`, 충돌은 강제로 가져온다(force). 클러스터에 쓰는 쪽은 operator뿐이다.
   - 하나가 거절되면 뒤의 리소스는 apply하지 않는다.
6. **상태 계산**: 아래 "상태 계산"으로 `status`·`reason`을 정한다(순수 함수). 4단계의 관찰과 5단계의 결과를 쓴다. apply로 바뀐 클러스터 상태는 그 변화가 만든 Watch 이벤트로 다시 처리될 때 반영된다.
7. **기록**: 저장된 값과 다를 때만 조건 `{_id, is_deleted: false}`로 `status`·`reason`을 `$set`한다. `updated_at`은 바꾸지 않는다. 그사이 삭제됐으면 갱신되지 않고 넘어간다.

## replicas 결정
| 조건 | replicas |
|---|---|
| `desired_state=stopped` | 0 |
| `desired_state=running`, 살아 있는 Pod가 이미 있음 | 1 |
| `desired_state=running`, 살아 있는 Pod가 없고 Quota status가 아직 비어 있음 | 0 (**대기**) |
| `desired_state=running`, 살아 있는 Pod가 없고 여유가 있음 | 1 |
| `desired_state=running`, 살아 있는 Pod가 없고, 여유에 이 job의 종료 중인 Pod 몫을 더하면 충분함 | 0 (**대기**) |
| `desired_state=running`, 살아 있는 Pod가 없고 그래도 여유가 없음 | 0 (**한도 보류**) |

- **살아 있는 Pod**: 종료 중이 아니고 phase가 `Failed`·`Succeeded`가 아닌 Pod. 퇴거(Evicted)된 Pod는 Quota `used`에 들어가지 않으므로 없는 것으로 본다.

- **왜 operator가 먼저 확인하나**: 한도를 넘는 Pod 생성이 실패하면 ReplicaSet 컨트롤러는 재시도 간격을 계속 늘린다. 실패가 3분 쌓인 뒤 한도가 생겨도 129초 뒤에야 Pod가 만들어졌다(k3d 실측). replicas를 0으로 내렸다가 1로 올리면 간격이 초기화되어 1초 만에 만들어졌다. 그래서 여유가 없으면 아예 띄우지 않고 기다렸다가, 여유가 생기면 바로 1로 올린다.
- **여유 계산**: `user-quota`의 `status.hard - status.used`가 Deployment Pod 템플릿의 requests 합(CPU·메모리) 이상인지 본다. 둘 다 충족해야 여유가 있다. requests와 limits가 같으므로 requests로 본다.
  - 수량은 쿠버네티스 수량 표기를 Decimal로 해석한다(float 금지).
  - `hard`에 키가 없으면 제한 없음, `used`에 키가 없으면 0이다.
- **종료 중인 Pod 몫**: 종료 중인 Pod는 유예 시간 동안 `used`에 남는다(k3d 확인). 중지 직후 다시 시작하면 자기 옛 Pod 때문에 여유가 없어 보인다. 이때는 replicas 0으로 기다리되 `failed`가 아니라 `pending`이다. 1로 두면 새 Pod가 Quota에 거절되어 재시도 간격이 쌓인다.
- **Quota status가 비어 있음**(네임스페이스를 막 만듦): 계산 전의 Quota가 있으면 생성이 거절될 수 있다. 그래서 띄우지 않고 `pending`으로 기다린다. status가 채워지면 ResourceQuota Watch가 다시 처리한다.
- **오차의 방향**: 생성 때는 admission이 `used`를 바로 올리고, 삭제 때는 quota 컨트롤러가 나중에 내린다. 그래서 여유는 실제보다 적게 보이는 쪽으로만 틀린다. 잠깐 보류될 수 있지만, `used`가 내려가면 ResourceQuota Watch로 바로 회복한다.
- **겹침**: 여러 job이 같은 여유를 두고 함께 깨면, 처리 순서상 앞선 것들이 모두 replicas 1이 될 수 있다. 하나는 성공하고 나머지는 ResourceQuota에 거절되어 `quota_exceeded`가 된다. 다음 처리에서 살아 있는 Pod가 없으므로 보류(replicas 0)로 바뀌어 재시도 간격이 초기화된다. 누가 이기는지는 정하지 않는다(공정성 없음).
- 스토리지·PVC 한도는 PVC apply가 거절되는 것으로 알 수 있다(apply 거절). apply는 operator가 다시 하므로 재시도 간격 문제가 없다.

## 상태 계산
입력은 `desired_state`, 처리 흐름 3~5단계의 결과(이름 충돌, 관찰, replicas 결정, apply 결과), 현재 시각이다. 위에서부터 처음 맞는 행을 고른다.

| # | 조건 | `status` | `reason` |
|---|---|---|---|
| 1 | apply가 거절됨 | `failed` | 아래 "apply 거절" |
| 2 | `desired_state=stopped` | `stopped` | null |
| 3 | apply를 미룸(이름 충돌) | `pending` | null |
| 4 | 종료 중이 아닌 Pod 중 Ready인 것이 있음 | `running` | null |
| 5 | 한도 보류 | `failed` | `quota_exceeded` |
| 6 | 대기(종료 중인 자기 Pod, Quota status 비어 있음) | `pending` | null |
| 7 | Pod 실패 신호가 있음 | `failed` | 아래 "Pod 실패 신호" |
| 8 | 그 밖(생성·시작 중, Ready를 잃음) | `pending` | null |

- PRD 표의 "실패 신호"를 두 종류로 나눴다. apply 거절은 `desired_state`와 상관없이 맨 먼저 본다. Pod 실패 신호는 Ready Pod가 없을 때만 본다. Recreate 전략과 replicas 1이라 Ready Pod와 실패한 Pod가 함께 있는 일은 드물고, 있으면 유저가 쓸 수 있으므로 `running`이다.
- 2행: `stopped`는 replicas 0이 반영됐다는 뜻이다. Pod가 종료 중이어도 기다리지 않는다(PRD).
- 이름 충돌이 있고 `desired_state=stopped`면 2행이 먼저라 `stopped`다. 띄울 것이 없으므로 기다리는 상태가 아니다.
- **종료 중**: `metadata.deletionTimestamp`가 있는 Pod. **Ready**: Pod 조건 `Ready=True`.

### 실패 사유 코드
`reason`은 아래 고정 코드 중 하나다. 콘솔이 코드를 문구로 바꾼다. 쿠버네티스 메시지(네임스페이스, Quota 값 등)는 응답에 싣지 않고 operator 로그에만 남긴다.

| 코드 | 뜻 |
|---|---|
| `quota_exceeded` | 유저당 한도(ResourceQuota)를 넘음 |
| `image_pull_failed` | 이미지를 받지 못함 |
| `crash_loop` | 컨테이너가 반복해서 죽음 |
| `unschedulable` | 배치될 노드가 없는 채로 오래 지남 |
| `invalid_manifest` | 클러스터가 매니페스트나 컨테이너 설정을 거절함 |

### apply 거절
| 쿠버네티스 응답 | `reason` |
|---|---|
| 403 Forbidden, 메시지에 `exceeded quota` | `quota_exceeded` |
| 400 Bad Request, 422 Invalid | `invalid_manifest` |

그 밖의 응답은 거절이 아니라 오류로 다룬다(아래 "에러/재시도 처리").

### Pod 실패 신호
종료 중이 아닌 Pod와, `spec.replicas`가 1 이상인 ReplicaSet에서 본다. 여러 개면 표의 위쪽이 이긴다.

| 신호 | `reason` |
|---|---|
| ReplicaSet 조건 `ReplicaFailure=True`이고 메시지에 `exceeded quota` | `quota_exceeded` |
| ReplicaSet 조건 `ReplicaFailure=True`, 그 밖의 메시지(LimitRange 위반 등). 단 `status unknown for quota`는 일시적이라 신호로 보지 않는다 | `invalid_manifest` |
| 컨테이너 대기 사유 `ErrImagePull`, `ImagePullBackOff`, `InvalidImageName` | `image_pull_failed` |
| 컨테이너 대기 사유 `CrashLoopBackOff` | `crash_loop` |
| 컨테이너 대기 사유 `CreateContainerConfigError`, `CreateContainerError` | `invalid_manifest` |
| Pod 조건 `PodScheduled=False`, 사유 `Unschedulable`, 그 조건의 전환 시각부터 `OPERATOR_UNSCHEDULABLE_TIMEOUT_SECONDS`(기본 300초) 이상 지남 | `unschedulable` |

- Quota 초과로 Pod를 만들지 못하면 Pod가 없으므로 ReplicaSet 조건으로 본다. Deployment의 같은 조건은 옛 ReplicaSet의 메시지가 남아 있을 수 있어 쓰지 않는다(k3d에서 확인). 한도가 생겨 Pod가 만들어지면 조건이 사라진다(확인).
- `unschedulable`은 시간이 지나야 생기는 신호라 이벤트가 없을 수 있다. resync가 다시 계산해 잡는다(최대 resync 주기만큼 늦다).
- 이미지는 서버가 고정하므로 `image_pull_failed`는 레지스트리·네트워크 문제다. 원인이 풀리면 kubelet이 다시 받아 회복한다.
- **이유 없이 `pending`에 머무는 경우**가 있다. 컨테이너는 돌지만 readiness가 끝내 통과하지 못하는 경우와, 이름 충돌이 계속되는 경우다(cleanup 전에는 옛 리소스가 지워지지 않는다). 둘 다 실패 신호로 보지 않는다. 앞의 것은 노트북 이미지가 고정이라 생기기 어렵고, 뒤의 것은 `component-operator-cleanup`이 풀어 준다.

## 유저 네임스페이스 리소스
모두 라벨 `app.kubernetes.io/managed-by=k8s-lab-operator`를 단다. 이름은 고정이다.

| 리소스 | 이름 | 내용 |
|---|---|---|
| Namespace | `user-{owner_id}` | 라벨 `user-id: {owner_id}` 추가 |
| ResourceQuota | `user-quota` | `requests.cpu`·`limits.cpu` = `USER_QUOTA_CPU`(기본 `4`), `requests.memory`·`limits.memory` = `USER_QUOTA_MEMORY`(기본 `8Gi`), `requests.storage` = `USER_QUOTA_STORAGE`(기본 `200Gi`), `persistentvolumeclaims` = `USER_QUOTA_PVC`(기본 `10`) |
| LimitRange | `user-limits` | 컨테이너 기본 requests·limits = small 프리셋, 최대 = large 프리셋. PVC 최대 = large 프리셋 저장 용량. 값은 `SIZE_PRESETS`에서 만든다 |
| NetworkPolicy | `allow-from-ingress` | 네임스페이스의 모든 Pod에 들어오는 트래픽은 `INGRESS_NAMESPACE`(기본 `kube-system`) 네임스페이스의 `INGRESS_POD_LABEL`(기본 `app.kubernetes.io/name=traefik`) Pod에서 온 것만 허용. 나가는 트래픽은 정하지 않는다(막지 않음). `from`의 **한 항목**에 `namespaceSelector`(라벨 `kubernetes.io/metadata.name`)와 `podSelector`를 함께 넣어 AND로 묶는다. 두 항목으로 나누면 OR가 되어 그 네임스페이스의 모든 Pod가 허용된다 |

- Quota 값은 환경 변수로 바꿀 수 있다. 작은 VM이나 테스트에서 한도 초과를 재현하려고 낮출 때 쓴다.
- LimitRange는 템플릿이 requests·limits를 고정하므로 안전망이다. 프리셋을 바꾸면 함께 바뀐다.
- NetworkPolicy는 같은 유저의 다른 job Pod에서 오는 트래픽도 막는다. job끼리 통신할 일이 없어 허용하지 않는다.

## 상태 변경(Side effect)
- **클러스터**: 위 네임스페이스 리소스와 job의 `resources`를 server-side apply한다. Deployment replicas는 `desired_state`를 따른다. 이 기능은 아무것도 지우지 않는다.
- **MongoDB `jobs`**: `status`·`reason`만 필드 단위로 갱신한다. 문서를 통째로 바꾸지 않고, `updated_at`을 바꾸지 않는다.

## 에러/재시도 처리
| 상황 | 처리 |
|---|---|
| 시작할 때 MongoDB에 연결할 수 없음, 클러스터 설정(kubeconfig·in-cluster)을 읽을 수 없음 | 기동 실패(0이 아닌 종료 코드) |
| 폴링·resync 중 MongoDB 실패·타임아웃 | 로그를 남기고 다음 주기에 다시 한다. 프로세스는 계속 돈다 |
| job 처리 중 클러스터 연결 끊김·타임아웃·5xx·409·429 | 일시적 오류. `status`를 바꾸지 않고 로그를 남긴다. 다음 resync가 다시 맞춘다 |
| 유저 네임스페이스가 없어짐(404), 지워지는 중(403, `being terminated`), Quota 계산 전(403, `status unknown for quota`) | 일시적 오류로 본다. 지금은 네임스페이스를 지우는 기능이 없고, 다음 resync에서 다시 만든다 |
| job 처리 중 403(Quota 초과가 아님) | operator 권한 설정 오류. `status`를 바꾸지 않고 에러 로그를 남긴다(유저 탓이 아니다) |
| job 처리 중 apply 거절(400·422, Quota 초과 403) | `failed`. 다음 resync에서 다시 apply하므로 원인이 사라지면 회복한다 |
| 저장된 문서가 모델 검증을 통과하지 못함 | 그 job을 건너뛰고 에러 로그. 다른 job은 계속 처리한다 |
| 처리 중 예상하지 못한 예외 | 그 job만 실패로 로그를 남기고 다음 job으로 간다 |
| Watch가 서버 timeout으로 정상 종료 | 오류가 아니다. 마지막 resourceVersion으로 바로 다시 Watch한다 |
| Watch 연결이 끊기거나 실패 | 지수 백오프 1초 → 2초 → … 최대 60초로 다시 연결. 이벤트를 하나 받으면 대기 시간을 1초로 되돌린다 |
| Watch가 410 Gone(resourceVersion 만료) | 예외로 오든 `ERROR` 이벤트(코드 410)로 오든 같게 처리한다. 처음부터 다시 목록을 받아 Watch하고 resync를 한 번 돌린다(대기 없이). bookmark 이벤트를 켜 410을 줄인다 |
| SIGTERM·SIGINT | 새 작업을 받지 않고, 처리 중인 job을 끝낸 뒤 종료한다 |

### 대가
- 일시적 오류에 job 단위 재시도 큐를 두지 않는다. resync(30초)가 재시도 역할을 한다. 그래서 일시적 오류에서 회복이 최대 resync 주기만큼 늦다.
- 같은 이름의 옛 리소스가 지워진 뒤 새 job 반영이 최대 resync 주기만큼 늦다. 정리 이벤트는 옛 job ID로 들어오고, PVC는 Watch 대상이 아니기 때문이다.
- 작업자가 하나라 resync가 큐를 채우면 유저 변경이 그 뒤에서 기다린다. job이 많아지면 반영 시간이 resync 처리 시간만큼 늘어난다. Tier 2 부하 측정에서 다시 본다.

## 동시성·반복
| 상황 | 결과 |
|---|---|
| 같은 job의 이벤트가 연달아 옴 | 큐에서 하나로 합쳐진다. 처리 중이면 끝난 뒤 한 번 더 처리한다 |
| operator가 `status`를 쓰기 직전에 API가 삭제함 | 조건 `is_deleted: false`라 갱신되지 않는다. 삭제를 덮어쓰지 않는다 |
| operator가 `desired_state`를 읽은 뒤 API가 바꿈 | 옛 값으로 한 번 맞추고 기록한다. API가 `updated_at`을 바꿨으므로 다음 폴링이 다시 처리한다 |
| 같은 job을 여러 번 처리 | apply·상태 계산·기록 모두 같은 결과다(멱등). 값이 같으면 DB에 쓰지 않는다 |
| operator를 두 개 띄움 | 지원하지 않는다(PRD 범위 제외). 둘 다 같은 결과를 쓰려 하므로 망가지지는 않지만 같은 작업을 두 번 한다 |
| operator가 멈춘 사이 DB·클러스터가 바뀜 | 시작 resync가 전체를 맞춘다 |

## 설정 (환경 변수)
| 이름 | 기본값 | 뜻 |
|---|---|---|
| `OPERATOR_POLL_INTERVAL_SECONDS` | `2` | DB 폴링 주기 |
| `OPERATOR_RESYNC_INTERVAL_SECONDS` | `30` | resync 주기 |
| `OPERATOR_UNSCHEDULABLE_TIMEOUT_SECONDS` | `300` | 배치 실패를 `unschedulable`로 보는 시간 |
| `USER_QUOTA_CPU`, `USER_QUOTA_MEMORY`, `USER_QUOTA_STORAGE`, `USER_QUOTA_PVC` | `4`, `8Gi`, `200Gi`, `10` | 유저당 ResourceQuota |
| `INGRESS_NAMESPACE`, `INGRESS_POD_LABEL` | `kube-system`, `app.kubernetes.io/name=traefik` | NetworkPolicy가 허용하는 Ingress 컨트롤러 |
| `MONGODB_URL`, `MONGODB_DB_NAME`, `MONGODB_TIMEOUT_MS` | API와 같음 | MongoDB |

- 숫자·수량 형식이 틀리거나 주기가 0 이하면 기동 실패다.
- 클러스터 접속은 in-cluster 설정이 있으면 그것을, 없으면 kubeconfig(현재 컨텍스트)를 쓴다.

## 의존 리소스
- **MongoDB `jobs`**: 읽기, `status`·`reason` 갱신. 새 필드는 없다. 폴링 조회(`updated_at` 범위)를 위한 인덱스는 PLAN에서 정한다.
- **쿠버네티스 API**: Namespace, ResourceQuota, LimitRange, NetworkPolicy, PersistentVolumeClaim, Deployment, Service(읽기·apply), Pod·ReplicaSet·ResourceQuota(목록·Watch).
- **다른 모듈**: `models/job_models.py`(`Job`, `SIZE_PRESETS`), `services/job_templates.py`(라벨 상수), `services/k8s_service.py`(클러스터 래퍼), `core/clock.py`.
- **공개 형식 변경**: job 응답의 `reason`이 위 고정 코드 중 하나 또는 null이 된다. 응답 스키마에 값 목록을 문서화한다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-job-lifecycle` | `desired_state`를 바꿀 때 `updated_at`도 함께 갱신한다. 그래야 폴링이 몇 초 안에 반영한다 |
| `component-operator-cleanup` | 같은 라벨(`job-id`)로 리소스를 찾아 지운다. 옛 리소스가 다 지워져야 같은 이름의 새 job이 apply된다(이 기능의 이름 충돌 확인). 유저 네임스페이스 리소스는 지우지 않는다 |
| `component-metering` | 구간은 `status`가 `running`이 될 때 열고, 다른 값이 될 때 닫는다. `running → pending`(Ready를 잃음)에서 닫을지는 metering이 정한다(PRD "확인 필요") |
| `domain-job-notebook` | Ingress는 Traefik으로 받는다. Traefik에서 노트북으로 가는 트래픽이 NetworkPolicy에 막히지 않는지 확인한다 |
| `ui-job-list` | `reason` 코드를 문구로 바꿔 보여 준다. 모르는 코드는 일반 실패 문구로 보여 준다 |
| 배포 | operator ServiceAccount에 위 "의존 리소스"의 권한을 준다. operator는 replicas 1로 하나만 띄운다. 노트북의 나가는 트래픽을 막지 않으므로, MongoDB·API·operator를 둔 네임스페이스에는 들어오는 트래픽을 제한하는 NetworkPolicy를 둔다. VM 크기에 맞춰 Quota 환경 변수를 낮춘다 |

## 확인한 쿠버네티스 동작 (k3d, k3s v1.35.5)
- Quota를 넘는 PVC apply는 403 Forbidden이고 메시지에 `exceeded quota`가 있다.
- Quota를 넘는 Pod는 ReplicaSet 조건 `ReplicaFailure=True`(사유 `FailedCreate`, 메시지에 `exceeded quota`)로 나타난다. Quota를 늘리면 Pod가 만들어지고 조건이 사라진다.
- 같은 때 Deployment의 `ReplicaFailure` 조건에는 옛 ReplicaSet의 다른 메시지가 남아 있었다.
- 종료 중인 Pod는 유예 시간 동안 Quota `used`에 남는다. 같은 apply로 Quota와 Pod를 함께 만들었을 때는 거절되지 않았다(status 비어 있음 거절은 재현하지 못했다. 다른 버전·타이밍 대비로 대기를 둔다).
- 실패가 3분 쌓인 ReplicaSet은 한도가 생기고 129초 뒤에 Pod를 만들었다. ReplicaSet에 annotation을 바꿔도 빨라지지 않았다(144초). Deployment replicas를 0→1로 바꾸면 1초 만에 만들었다. 실패가 쌓이지 않은 경우는 한도가 생기고 1초 안이었다.
- 위 NetworkPolicy를 둔 네임스페이스에서 readinessProbe(HTTP)가 통과해 Pod가 Ready가 된다. 노드에서 Pod로 가는 probe는 막히지 않는다. 다른 네임스페이스의 Pod에서 Service로 가는 요청은 막힌다.

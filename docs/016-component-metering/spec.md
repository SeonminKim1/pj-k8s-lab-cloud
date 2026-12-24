# Component: workspace metering

- **역할**: workspace operator의 반영 결과로 사용 구간(`usage_segments`)을 열고, 마지막 확인 시각을 올리고, 닫는다. CR이 사라진 뒤에도 열려 있는 구간을 찾아 닫는다.
- **실행 방식**: operator 프로세스 안에서 돈다(API에는 없다).
  - 구간 열기·확인·닫기: 객체별 daemon의 반영 한 번(`WorkspaceReconcileService.reconcile`) 끝과 삭제 handler(`cleanup`) 끝에서 부른다. 주기는 반영 주기(`OPERATOR_RECONCILE_INTERVAL_S`, 기본 60초)를 따른다.
  - 고아 구간 훑기: operator startup에서 한 번, 그 뒤 `OPERATOR_USAGE_SWEEP_INTERVAL_S`(기본 300초)마다 도는 백그라운드 태스크 하나.
- **트리거 조건**: 반영에서 계산한 `phase`와 관찰한 Pod. 삭제 handler가 하위 리소스를 모두 지운 것을 확인한 때. 훑기 주기.

## 판단 입력
반영 한 번에서 이미 얻은 값만 쓴다. 쿠버네티스 요청을 늘리지 않는다.

| 입력 | 출처 |
|---|---|
| 이번 `phase` | `compute_status` 결과 |
| 이전 `phase` | 반영 시작 때 복사한 CR의 `status.phase` |
| Pod | `list_pods` 결과 중 지워지는 중이 아닌 것(상태 계산과 같다) |
| 지금 | 주입한 `Clock.now()` (관찰 시각) |
| 열린 구간 | `UsageSegmentRepository.get_open(uid)` |

`PodState`에 두 값을 더한다. 쿠버네티스 시각은 초 단위다.
- `ready_changed_at`: 조건 `Ready`의 `lastTransitionTime`(없으면 None). Ready가 True면 Ready가 된 시각, False면 Ready를 잃은(또는 처음부터 아니었던) 시각이다.
- `created_at`: Pod의 `creationTimestamp`. 끝 시각의 증거로 쓸 수 있는 Pod를 가른다.

## 처리 흐름

### 반영 끝 (`WorkspaceMeteringService.record`)
status를 쓴 뒤(`_record`), 결과가 `GONE`이 아닐 때 부른다.

| 이번 phase | 열린 구간 | 하는 일 |
|---|---|---|
| `Running` | 없음 | 연다(`open`). 시작 = Ready 시작. 저장소가 아래 "열기 규칙"으로 보정한다 |
| `Running` | 있음, Ready 시작 ≤ 마지막 확인 | `touch(지금)` |
| `Running` | 있음, Ready 시작 > 마지막 확인 | 그 사이 Ready가 끊겼다(operator가 꺼진 동안 Pod가 바뀜). 옛 구간을 `interrupted`, 끝 모름으로 닫고 Ready 시작으로 새로 연다 |
| `Stopped` | 있음 | `stopped`로 닫는다. 끝 = 아래 "끝 시각" |
| `Failed` | 있음 | `failed`로 닫는다. 끝 = 아래 "끝 시각" |
| `Pending` | 있음 | `interrupted`로 닫는다. 끝 = 아래 "끝 시각" |
| 그 밖 | 없음 | 아무것도 하지 않는다 |

- "Ready 시작"은 지금 Ready인 Pod들의 `ready_changed_at` 중 가장 이른 것이다. 하나라도 None이면 지금으로 둔다(시작은 모르면 늦게). 열린 구간이 있고 Ready 시작이 None이면 끊김을 판정하지 않고 `touch`한다.
- 크기는 바꿀 수 없으므로(CRD `self == oldSelf`) 열린 구간의 단가가 workspace와 어긋나는 경우는 없다.

### 열기 규칙 (저장소 `open`, `domain-usage-segment` 수정)
확인과 열기 사이에 경합이 없도록 workspace 잠금 안에서 정한다.

| 조건 | 결과 |
|---|---|
| 이 uid에 `deleted`로 닫힌 구간이 있음 | 열지 않고 None을 돌려준다. 삭제와 겹쳐 돌던 반영이 지운 뒤에 다시 여는 것을 막는다(CR uid는 다시 쓰이지 않는다) |
| 이미 열린 구간이 있음 | 그 구간을 돌려준다 |
| 시작이 마지막 끝 시각보다 이름 | 시작 = `max(관찰 시각, 마지막 끝)`. Ready 증거가 마지막 닫기 이전이면 그 Ready는 이미 청구했거나 일부러 청구하지 않은 것이다(예: `Failed` 동안 살아 있던 Pod). 다시 쓸 수 있게 된 시각은 지금이다 |
| 그 밖 | 시작 그대로 |

- 015의 "마지막 끝 시각으로 당겨 올린다"를 "관찰 시각으로"로 바꾼다. 당겨 올리면 `Failed`로 닫은 구간이 회복할 때 Failed 기간 전체가 다시 청구된다.
- `Failed`는 Ready Pod가 있어도 닫는다(PRD 규칙). 회복해 `Running`이 되면 새 구간을 연다.

### 끝 시각
유저에게 불리하지 않은 쪽으로 정한다. 아래에서 처음 맞는 것을 쓴다.

| 조건 | 끝 시각 |
|---|---|
| 이번 반영에서 `Running`을 벗어났고(이전 phase가 `Running`), operator가 쓸 수 없게 함: 이번 phase가 `Stopped`, 또는 Ready Pod가 남아 있음(apply 거절), 또는 Pod를 관찰하지 않음(`tenant_not_found`) | 지금 |
| Ready가 아닌 Pod 중 마지막 확인 이전에 만들어졌고(`created_at` ≤ 마지막 확인) `ready_changed_at`이 마지막 확인 이후인 것이 있음 | 그중 가장 이른 시각(지금보다 늦으면 지금) |
| 그 밖(Pod가 없음, 시각을 모름, 이미 전에 `Running`을 벗어남) | 끝 모름 → 저장소가 마지막 확인 시각으로 닫는다 |

- 첫 행은 Pod가 아직 Ready인데 쓸 수 없게 한 경우다. 이번 반영이 바꾼 것이므로 지금이 정확하다. 이전 phase가 이미 `Running`이 아니면(앞 반영의 닫기가 DB 오류로 실패함) 지금은 늦을 수 있어 끝 모름으로 둔다.
- 첫 행의 `Stopped`는 Pod가 이미 종료 중이라 목록에서 빠져도 지금이다. 이번 반영이 replicas 0을 반영했고, 그때까지 쓸 수 있었다.
- 둘째 행은 마지막으로 Ready를 본 때 이미 있던 Pod만 증거로 쓴다. 그 뒤에 생긴 Pod(`Recreate`가 옛 Pod가 사라진 뒤 띄운 것)의 Ready=False 시각은 실제 끝보다 늦어 더 청구한다. 그중 가장 이른 것이 덜 청구하는 쪽이다.
- `tenant_not_found`는 Pod를 관찰하지 않는다(Pod 목록이 비어 있다). 이전 phase가 `Running`이면 지금, 아니면 끝 모름이다.

### 삭제 (`WorkspaceMeteringService.close_deleted`)
- `cleanup`이 이 CR의 하위 리소스가 하나도 남지 않았음을 확인한 반영에서, True를 돌려주기 직전에 `deleted`로 닫는다. 끝 = CR의 `deletionTimestamp`.
- 마지막에 닫는 이유: 삭제와 겹쳐 돌던 daemon의 반영이 그 전에 연 구간도 여기서 닫힌다. kopf는 삭제가 시작돼도 이미 돌고 있는 반영을 끊지 않는다. 그 반영이 이 닫기 뒤에 `open`에 닿으면 "열기 규칙"의 첫 행이 막는다.
- **한계**: 삭제 때 열린 구간이 없으면(처음 `Running`이 되기 직전, 재시작 직후) `deleted` 행이 남지 않아 "열기 규칙"의 첫 행이 막지 못한다. 이때 겹쳐 돌던 반영이 연 구간은 CR이 사라진 뒤 훑기가 `interrupted`, 끝 모름(마지막 확인 = 연 시각 근처)으로 닫으므로 더 청구는 거의 없다. 길이 0인 `deleted` 행을 남기는 방법은 행이 늘고 집계에 의미 없는 행이 생겨 버렸다.
- 닫기가 실패하면 예외를 올린다. handler가 재시도하고 finalizer는 남는다(PRD 규칙).

### 고아 구간 훑기 (`WorkspaceMeteringService.sweep`)
1. `list_open()`으로 열린 구간을 모두 읽는다.
2. `last_seen_at`이 `지금 - OPERATOR_USAGE_SWEEP_INTERVAL_S`보다 이른 것만 본다. 반영이 돌고 있는 workspace는 반영 주기마다 확인 시각이 올라가므로 빠진다(삭제와 겹치는 경합을 피한다).
3. 구간의 `owner_id`·`workspace_name`으로 CR을 조회한다. 없거나 uid가 다르면 `interrupted`, 끝 모름으로 닫는다.
4. CR이 있으면 건드리지 않는다(그 workspace의 반영이 맞춘다).

- 하나가 실패해도 나머지를 계속한다. 실패는 경고 로그만 남기고 다음 주기에 다시 본다.
- 처음 한 번은 startup에서 돈다. operator가 꺼진 동안 손으로 지운 CR의 구간이 여기서 닫힌다.

## 상태 변경(Side effect)
- PostgreSQL `usage_segments`에만 쓴다(`domain-usage-segment` 저장소). CR·하위 리소스·status는 바꾸지 않는다.
- 쓰기량: `Running` workspace마다 반영 주기에 조회 하나와 UPDATE 하나. 그 밖의 workspace는 반영마다 조회 하나. 전이 때 열기·닫기 하나씩.
- DB 장애 동안에는 metering이 실패한 workspace가 `OPERATOR_RETRY_S`마다 다시 반영돼 쿠버네티스 요청과 경고 로그가 는다. 장애가 끝나면 바로 맞추기 위해 받아들인다.

## 에러/재시도 처리
| 상황 | 처리 |
|---|---|
| 반영 중 DB 오류(연결 실패, 타임아웃, 그 밖의 예외) | `record`가 잡는다. 하위 리소스 반영과 status 쓰기는 이미 끝났다. 일시적 오류(`sqlalchemy.exc.OperationalError`·`InterfaceError`·풀 대기 `TimeoutError`)는 경고이고, 반영 결과를 `PENDING`으로 바꿔 `OPERATOR_RETRY_S` 뒤 다시 맞춘다. 그 밖은 스택을 담은 에러 로그이고 결과는 그대로 둔다(다시 해도 같은 실패라 짧은 주기로 되풀이하지 않는다. 다음 반영 주기에 다시 맞춘다) |
| 삭제 중 DB 오류 | `cleanup`이 그대로 올린다. 삭제 handler가 로그를 남기고 `OPERATOR_RETRY_S` 뒤 다시 한다. finalizer는 남는다 |
| 훑기 중 DB·쿠버네티스 오류 | 구간 하나 단위로 잡아 경고 로그. 다음 주기에 다시 본다 |
| operator 시작 때 DB 연결 실패 | startup에서 연결을 확인하고 실패하면 operator가 끝난다(재시작은 배포의 재시작 정책). 반영 중 끊김과 달리 설정 오류일 가능성이 크다 |
| 저장소가 시간대 없는 시각을 받음 | 버그다. 쿠버네티스 시각과 `Clock`은 모두 UTC aware다 |

- 로그에 쿠버네티스·DB 메시지 말고 유저 정보를 더 싣지 않는다(이름·네임스페이스는 기존 로그와 같다).

## 설정
| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `DATABASE_URL` 등 `core/db/postgres.py`의 값 | API와 같다 | operator가 붙는 DB |
| `OPERATOR_USAGE_SWEEP_INTERVAL_S` | 300 | 고아 구간 훑기 주기이자, 훑기 대상의 "마지막 확인이 이보다 오래됨" 기준. `OPERATOR_RECONCILE_INTERVAL_S`의 2배 이상이어야 한다(아니면 시작 실패. 반영 중인 구간을 닫지 않게) |

## 의존 리소스
- PostgreSQL `usage_segments`(`repository/usage_segment_repository.py`)
- `repository/workspace_repository.py`의 `get`(훑기)
- `services/k8s_service.py`의 `PodState`(`ready_changed_at` 추가)
- `services/workspace_reconcile_service.py`(부르는 곳), `operators/main.py`(엔진·훑기 태스크 조립)
- `core/clock.py`, `core/operator_settings.py`

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 반영 끝 표의 행마다(열기, touch, 끊김 감지 후 다시 열기, 닫기 셋), 끝 시각 표의 행마다(나중에 생긴 Pod는 증거가 아님 포함), Ready 시각 None | 단위(`tests/test_workspace_metering_service.py`, 가짜 저장소) |
| 열기 규칙: `deleted` 뒤 열지 않음, 마지막 끝 이전 시작은 관찰 시각, 삭제 닫기와 겹친 열기 | 통합(`tests/integration/test_usage_segment_repository.py`·`_concurrency.py`) |
| DB 오류가 나도 반영이 status를 쓰고, 일시적 오류면 `PENDING`, 그 밖은 원래 결과를 돌려줌. 삭제는 닫기 실패 시 올려 finalizer를 남김 | 단위(`tests/test_workspace_reconcile_service.py`) |
| 훑기: 오래된 구간만, CR 없음·uid 다름만 닫음, 하나 실패해도 계속 | 단위 |
| `ready_changed_at` 파싱 | 단위(`tests/test_k8s_service.py`) |
| 설정 검증(`OPERATOR_USAGE_SWEEP_INTERVAL_S` ≥ 반영 주기 × 2) | 단위 |
| PRD 완료 기준 여섯 가지(열기, 중지·재시작, 삭제, operator 꺼진 사이 Pod 교체, `Failed`, startup 훑기). `Failed`에서 회복하면 새 구간 시작이 회복 시각 이후 | 클러스터(`tests/k8s/test_workspace_metering.py`, operator + 테스트 DB) |

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `component-idle-stop` | 034에서 정함: `desiredState: Stopped`와 같은 patch에 annotation `k8slab.io/idle-stopped-generation`(그 patch로 오를 generation)을 남기고, metering은 phase `Stopped`이고 annotation = 지금 generation이면 `idle`로 닫는다(`docs/034-component-idle-stop/spec.md` "중지 사유와 metering") |
| `component-billing-daily` | 닫힌 구간과 열린 구간(마지막 확인 시각까지 잠정)을 집계한다(017에서 바뀜). 같은 workspace의 구간은 `interrupted`로 끊겼다 다시 열릴 수 있다(겹치지 않음은 DB가 보장) |
| 배포 | operator Deployment에 `DATABASE_URL`과 DB 접속을 허용한다(같은 DB 계정, 권한 분리는 배포에서). operator 재시작 정책이 있어야 DB 연결 실패로 끝난 operator가 다시 뜬다 |

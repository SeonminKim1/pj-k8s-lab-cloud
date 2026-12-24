# Component: workspace 유휴 자동 중지

- **역할**: `Running`인 notebook workspace의 JupyterLab에 활동을 묻고, 유휴 시간(기본 30분) 동안 활동이 없으면 `spec.desiredState`를 `Stopped`로 바꾼다. 같은 patch에 중지 사유를 남겨 metering이 구간을 `idle`로 닫게 한다.
- **실행 방식**: operator 프로세스 안, 객체별 daemon의 반영 한 번(`WorkspaceReconcileService.reconcile`) 끝에서 부른다. 주기는 반영 주기(`OPERATOR_RECONCILE_INTERVAL_S`, 기본 60초)를 따른다. 별도 태스크를 두지 않는다.
- **트리거 조건**: 이번 반영에서 계산한 `phase`가 `Running`이고, CR이 정리 중이 아니고, 소유 `Tenant`가 `Ready`이고(아니면 토큰 Secret 권한이 없을 수 있다), apply 거절이 없고, 타입이 활동을 잴 수 있는 것(지금은 `notebook`)일 때.

## JupyterLab 실측 (k3d, `quay.io/jupyter/minimal-notebook:2026-12-07`)
판정 규칙은 아래 실측에 기댄다. 노트북 이미지를 바꾸면 다시 확인한다.

| 확인한 것 | 결과 |
|---|---|
| `GET /api/status`(토큰 헤더) | `last_activity`·`started`(UTC, 마이크로초, `Z`)와 `kernels`(개수)를 준다. 불러도 `last_activity`가 바뀌지 않는다. 토큰이 없으면 403 |
| `GET /api/kernels` | 커널마다 `execution_state`(`idle`·`busy` 등)를 준다. **그냥 부르면 그것 자체가 활동으로 기록된다**(`last_activity`가 호출 시각으로 바뀜). `?no_track_activity=1`을 붙이면 기록되지 않는다 |
| 출력 없이 70초 도는 셀 | 도는 동안 `last_activity`가 그대로이고, 끝날 때 끝난 시각으로 바뀐다. 도는 동안 `/api/kernels`는 `busy` |
| 화면에 띄운 JupyterLab 탭(조작 없음) | 약 12~18초마다 `last_activity`가 바뀐다. 탭을 닫으면 멈춘다 |
| 숨긴 탭(`visibilityState=hidden`) | 숨긴 뒤 약 1분에 한 번 바뀌고, 그 뒤 29분 넘게 바뀌지 않았다(35분 측정). 다른 탭으로 옮겨 간 채 잊은 workspace는 유휴 시간 뒤 멈춘다 |
| readinessProbe(`GET /api`, 토큰 없음) | 활동으로 기록되지 않는다(위 70초 셀 측정 동안 probe가 2초마다 돌았다) |

## 판정 (순수 함수)
입력: `/api/status` 응답, 필요할 때만 `/api/kernels` 응답, 지금(operator 시계), 유휴 시간. 결과는 `ACTIVE`·`IDLE`·`UNKNOWN` 중 하나다. 위에서부터 처음 맞는 것을 쓴다.

| 조건 | 결과 |
|---|---|
| `/api/status`를 얻지 못함, 또는 `last_activity`·`kernels`가 없거나 형식이 틀림 | `UNKNOWN` |
| 지금 − `last_activity` < 유휴 시간 (`last_activity`가 지금보다 늦어도 여기) | `ACTIVE` |
| `kernels`가 0 | `IDLE` |
| `/api/kernels`를 얻지 못함, 또는 형식이 틀림 | `UNKNOWN` |
| `execution_state`가 `idle`·`dead`가 아닌 커널이 하나라도 있음(`busy`·`starting` 등, 모르는 값 포함) | `ACTIVE` |
| 그 밖 | `IDLE` |

- `/api/kernels`는 늘 `?no_track_activity=1`을 붙여 부른다. 빼면 operator의 확인이 활동으로 기록돼 영원히 유휴가 되지 않는다. 요청을 줄이려고 유휴 후보일 때만 부른다.
- busy인 셀이 끝나면 Jupyter가 끝난 시각을 기록하므로, 멈추는 것은 셀이 끝나고 유휴 시간이 지난 뒤다.
- 화면에 띄운 탭은 활동이다(PRD 확인 결과, Jupyter 기준 그대로).
- **터미널·백그라운드 프로세스는 재지 않는다**: JupyterLab 터미널에서 도는 작업이나 셀이 띄운 백그라운드 프로세스는 busy 커널이 아니다. 출력이 없으면 유휴 시간 뒤 멈춘다.

## 처리 흐름
반영이 status를 쓰고 metering `record`까지 마친 뒤 부른다. 반영 결과가 `SETTLED`일 때만 부른다(`GONE`이면 CR이 없고, `PENDING`이면 구간 기록이 일시적 DB 오류로 실패해 재시도 주기로 곧 다시 반영하므로 그때마다 노트북에 묻지 않는다).

1. 트리거 조건이 아니면 끝낸다.
2. 이번 반영이 apply에 쓴 노트북 토큰을 쓴다(`Tenant`가 `Ready`인 반영은 apply 전에 Secret에서 이 CR uid 소유의 토큰을 읽는다). Secret을 다시 읽지 않는다.
3. 노트북에 `GET /api/status`를 보낸다. 주소는 아래 "노트북 주소", 헤더 `Authorization: token <토큰>`. 요청 규칙은 아래 "노트북 응답은 믿지 않는다".
4. 판정 표대로 판정한다(필요하면 `GET /api/kernels`). `IDLE`이 아니면 끝낸다.
5. CR을 다시 읽는다. 없거나, uid가 다르거나, 정리 중이거나, `metadata.generation`이 이번 반영의 것과 다르거나, `spec.desiredState`가 `Running`이 아니면 끝낸다(판정 뒤 유저가 spec을 바꿨다).
6. 다시 읽은 CR의 `resourceVersion`을 조건으로 merge patch한다.
   - `spec.desiredState: Stopped`
   - annotation `k8slab.io/idle-stopped-generation`: 다시 읽은 `generation + 1`(이 patch로 spec이 바뀌어 올라갈 값)
   - 409(그 사이 바뀜)·404면 끝낸다. 다음 반영에서 처음부터 다시 판정한다.
7. 성공하면 info 로그(네임스페이스, 이름, 마지막 활동 시각)를 남긴다. 이 patch의 watch 이벤트가 daemon을 깨워, 다음 반영이 replicas 0을 반영하고 구간을 닫는다.

### 노트북 주소
| `OPERATOR_NOTEBOOK_ENDPOINT` | 요청 대상 |
|---|---|
| 비어 있음(기본, 클러스터 안 operator) | `http://<workspace 이름>.<네임스페이스>.svc:8888` (렌더러가 만든 Service) |
| `http://host:port` (클러스터 밖 operator, 클러스터 테스트) | 그 주소에 `Host: <workspace 호스트>` 헤더를 붙인다(Ingress로 들어간다) |

- 노트북 Pod의 NetworkPolicy는 operator Pod와 Ingress 컨트롤러에서 오는 트래픽을 이미 받는다(`tenant_manifests.py`). 새 허용은 없다.

### 노트북 응답은 믿지 않는다
노트북 Pod는 유저 코드가 도는 곳이다. 유저는 8888 포트에 자기 서버를 띄워 아무 응답이나 줄 수 있다. operator가 유저가 통제하는 서버에 붙는 곳은 여기뿐이므로 아래를 지킨다.

| 규칙 | 막는 것 |
|---|---|
| 리다이렉트를 따라가지 않는다(3xx는 `UNKNOWN`) | operator 위치에서 내부 주소로 요청하게 만드는 것(SSRF), 토큰 헤더를 다른 곳으로 보내게 만드는 것 |
| 쿠키를 저장하지 않는다 | 한 유저의 노트북이 심은 쿠키가 다른 유저의 노트북 요청에 실리는 것(클러스터 밖 모드는 모든 요청 주소가 같다) |
| 요청 하나의 전체 시간 5초(고정) | 느린 응답으로 daemon을 붙잡는 것 |
| 응답 본문 64KiB 상한. 넘으면 읽기를 멈추고 `UNKNOWN` | 큰 응답으로 operator 메모리를 쓰게 하는 것 |
| 압축을 요청하지 않고(`Accept-Encoding: identity`) 압축된 응답도 풀지 않는다 | 압축 폭탄(작은 응답이 풀리며 메모리를 쓰는 것) |
| `application/json`이 아니거나, JSON으로 읽지 못하거나(깊은 중첩 포함), 판정에 쓰는 필드의 형식이 틀리면 `UNKNOWN` | 해석 오류, 파서 예외가 판정 밖으로 나가는 것 |
| 응답은 판정에만 쓰고 저장·로그에 싣지 않는다 | 유저 입력이 CR·DB·로그로 흘러가는 것 |

- 유저가 `last_activity`를 미래로 꾸미거나 커널을 늘 `busy`로 보이게 하면 멈추지 않는다. 손해는 그 유저의 과금과 실행 한도뿐이라 받아들인다.

### 중지 사유와 metering
- **사유 판단**: CR의 `k8slab.io/idle-stopped-generation`이 지금 `metadata.generation`과 같으면 지금의 `Stopped`는 유휴 자동 중지다. 유저가 다시 시작하거나 중지하면 generation이 올라가 어긋나므로 사유가 저절로 무효가 된다. API는 annotation을 지우지 않는다.
- **metering 변경**(`WorkspaceMeteringService.record`): 이번 phase가 `Stopped`이고 위 사유가 유휴면 끝 사유를 `stopped` 대신 `idle`로 닫는다. 끝 시각 규칙은 그대로다(016 "끝 시각" 첫 행, replicas 0 반영 시각).
- 구간을 먼저 닫지 않는다. 016이 넘긴 규칙(먼저 닫으면 옛 spec의 반영이 다시 열어 짧은 구간이 남는다)을 이 방식으로 지킨다.
- 이후 `api-` 기능은 같은 판단(annotation = generation, `desiredState=Stopped`)으로 "유휴로 자동 중지됨"을 보여 준다.

## 상태 변경(Side effect)
| 대상 | 쓰기 |
|---|---|
| `Workspace` CR | `spec.desiredState`(`Running` → `Stopped`만)와 annotation `k8slab.io/idle-stopped-generation`. status는 이 기능이 쓰지 않는다(다음 반영이 쓴다) |
| `usage_segments` | 이 기능이 직접 쓰지 않는다. metering이 끝 사유 `idle`로 닫는다 |
| 노트북 | 읽기만. `/api/kernels`는 `?no_track_activity=1`을 붙여 활동으로 기록되지 않게 한다(위 판정). `/api/status`는 원래 기록되지 않는다 |

- 요청량: `Running` workspace마다 반영 주기에 노트북 요청 하나. 유휴 후보일 때 노트북 요청 하나, CR 조회 하나, patch 하나가 더해진다.

## 에러/재시도 처리
| 상황 | 처리 |
|---|---|
| 노트북 연결 실패·타임아웃·3xx·4xx·5xx, JSON이 아님, 크기 초과, 필드 형식이 틀림 | `UNKNOWN`. 멈추지 않는다. 경고 로그(사유 종류와 상태 코드만. 클러스터 테스트가 operator 로그의 `forbidden`·`(403)`을 권한 오류로 보므로 "상태 코드 403"처럼 쓴다). 주소 설정이나 NetworkPolicy가 틀려 모든 workspace가 조용히 멈추지 않는 것을 운영자가 알 수 있게 한다. 다음 반영 주기에 다시 묻는다 |
| CR 조회·patch의 쿠버네티스 오류(409·404 제외) | 일시적 오류는 경고, 그 밖은 에러 로그(`is_transient_error`). 멈추지 않는다 |
| 유휴 확인 전체 | 잡아서 로그만 남긴다. 반영 결과(`ReconcileOutcome`)와 status·metering을 바꾸지 않는다(유휴 확인이 반영을 막지 않는다) |

- 로그·예외 메시지에 노트북 토큰과 요청 헤더를 싣지 않는다. 노트북 응답 본문도 싣지 않는다.

### 대가
- **새 토큰을 apply한 반영**: Secret이 없어 새 토큰을 만든 반영에서는 옛 Pod가 아직 Ready라 phase가 `Running`일 수 있다. 새 토큰으로 묻다가 403을 받아 `UNKNOWN`이 되고 경고가 한 번 남는다. 해는 없다.
- **`idle`이 `interrupted`로 닫히는 좁은 경우**: replicas 0을 반영한 반영의 닫기가 DB 오류로 실패하고, 다시 하기 전에 유저가 다시 시작하면, 다음 반영의 phase가 `Pending`·`Running`이라 구간이 `interrupted`(마지막 확인 시각)로 닫힌다. 유저 중지(`stopped`)에도 있는 동작이고 더 청구하지 않는다.
- **유휴 patch 직후의 유저 중지는 `idle`로 남는다**: 이미 `Stopped`라 유저의 중지는 바꾸는 것이 없고 generation이 오르지 않는다. 먼저 멈춘 쪽이 사유가 된다.
- **아주 빠른 중지 → 시작 직후 다시 멈출 수 있다**: 유휴 시간이 지난 노트북을 유저가 중지하고 operator가 replicas 0을 반영하기 전에 다시 시작하면, 옛 Pod가 그대로라 `last_activity`가 옛 값이어서 다음 반영이 다시 멈춘다. 시작 이벤트가 daemon을 바로 깨워 창이 매우 좁고, 유저는 다시 시작하면 된다.

## 설정
| 환경 변수 | 기본값 | 뜻 |
|---|---|---|
| `OPERATOR_IDLE_TIMEOUT_S` | 1800 | 유휴 시간(초). 0보다 크고 1년(31536000) 이하. 모든 유저에게 같다. 실제로 멈추는 것은 이 시간 뒤 최대 한 반영 주기 안이다 |
| `OPERATOR_NOTEBOOK_ENDPOINT` | 빈 값 | 위 "노트북 주소". 값이 있으면 `http://` 또는 `https://`로 시작하는 주소여야 한다(아니면 시작 실패) |

## 의존 리소스
- 쿠버네티스: `Workspace` CR 읽기·patch(operator는 이미 `workspaces` `get`·`patch`를 가진다). 토큰은 반영이 읽은 것을 받는다. RBAC 변경 없음.
- 노트북 Pod의 JupyterLab HTTP API(`/api/status`, `/api/kernels`).
- HTTP 클라이언트: `aiohttp`(kopf가 이미 쓰는 라이브러리. 런타임 의존성에 명시한다). 이벤트 루프를 막지 않는 async 호출이어야 한다(동기 호출이면 모든 daemon이 멈춘다).
- `services/workspace_reconcile_service.py`(부르는 곳), `services/workspace_metering_service.py`(끝 사유), `repository/workspace_repository.py`(다시 읽기·조건부 patch), `models/workspace_models.py`(annotation·`resourceVersion`), `core/operator_settings.py`.

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 판정 표의 행마다(형식 틀림 여러 가지, `last_activity`가 미래, 커널 0, busy·starting·모르는 상태, idle·dead만). 유휴 후보가 아니면 `/api/kernels`를 부르지 않음 | 단위(판정 순수 함수) |
| 처리 흐름 5·6단계: 다시 읽은 CR의 generation이 다름·`Stopped`·정리 중·없음이면 patch하지 않음. 409·404면 끝냄. patch 본문(desiredState, annotation = generation + 1, resourceVersion) | 단위(가짜 저장소·가짜 노트북) |
| 노트북·쿠버네티스 오류가 반영 결과·status·metering을 바꾸지 않음. 로그에 토큰이 없음 | 단위 |
| 노트북 클라이언트: 리다이렉트를 따라가지 않음, 64KiB를 넘는 응답·JSON 아닌 응답은 `UNKNOWN`, 타임아웃 | 단위(로컬 가짜 HTTP 서버) |
| metering: annotation = generation이면 `idle`, 어긋나면 `stopped`. 앞 반영의 닫기가 실패해 이전 phase가 이미 `Stopped`여도 사유는 `idle` | 단위(`tests/test_workspace_metering_service.py`) |
| 트리거 조건: `Tenant`가 `Ready`가 아니면 노트북에 묻지 않음 | 단위 |
| 저장소의 조건부 patch가 실제로 409를 냄 | 클러스터 |
| 설정 검증(양수, 주소 형식) | 단위 |
| PRD 완료 기준 넷(그냥 두면 `idle`로 멈춤, busy 커널이면 안 멈춤, 노트북 요청이 이어지면 안 멈춤, 다시 시작 뒤 중지는 `stopped`) | 클러스터(`tests/k8s/`, operator + 테스트 DB, 유휴 시간 짧게) |

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| 후속 `api-` (유휴 중지 표시) | `desiredState=Stopped`이고 annotation `k8slab.io/idle-stopped-generation`이 `metadata.generation`과 같을 때만 유휴 자동 중지로 보인다. annotation만 보지 않는다(옛 값이 남아 있다). 자동 중지 뒤 유저가 중지를 다시 눌러도 값이 같아 generation이 오르지 않으므로 계속 유휴 중지로 보인다(과금 결과는 같다) |
| 후속 `ui-` (유휴 중지 표시) | 남은 시간("N분 뒤 자동 중지")은 이 기능이 내보내지 않는다. 필요하면 `api-` 기능에서 정한다(화면에 띄운 탭은 늘 활동이라 의미가 적다) |
| 새 workspace 타입 | 활동을 잴 방법이 없으면 자동 중지하지 않는다(트리거 조건). 방법을 더하면 판정을 타입별로 나눈다 |

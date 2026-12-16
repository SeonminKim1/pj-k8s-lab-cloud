# PLAN: component-operator-reconcile

경로는 모두 `backend/` 기준이다.

## 구조
operator는 API와 같은 `models/`·`repository/`·`services/`를 쓰고, 엔트리포인트만 `src/operator_main.py`로 따로 둔다(`docs/overview.md` 5장).

| 층 | 모듈 | 하는 일 |
|---|---|---|
| 판단(순수 함수) | `services/job_status.py` | replicas 결정, 실패 신호 판정, 상태 계산. 입력은 관찰 모델뿐이다 |
| 판단(순수 함수) | `services/tenant_manifests.py` | 유저 네임스페이스 리소스 4개의 매니페스트 |
| 한 job 맞추기 | `services/reconcile_service.py` | SPEC "처리 흐름" 1~7단계. 저장소와 `K8sService`를 주입받는다 |
| 클러스터 래퍼 | `services/k8s_service.py` | 쿠버네티스 호출과 응답 → 관찰 모델·내부 예외 변환. 쿠버네티스 클라이언트는 여기서만 쓴다 |
| 실행 루프 | `services/operator_service.py` | 작업 큐, DB 폴링, resync, Watch 세 개, 종료 처리 |

- **판단을 순수 함수로 뺀 이유**: SPEC의 상태 표·replicas 표·실패 신호 표가 이 기능의 핵심 규칙이다. 클러스터 없이 표의 모든 행을 단위 테스트로 확인하려고 쿠버네티스 객체를 모르는 함수로 둔다.
- **비동기와 동기 클라이언트**: 공식 `kubernetes` 클라이언트(`CLAUDE.md` 스택)는 동기다. `kubernetes_asyncio`는 스택 규칙과 달라 쓰지 않는다.
  - 일반 호출: `K8sService`의 메서드는 `async`로 두고 안에서 `asyncio.to_thread`로 부른다. 모든 호출에 `_request_timeout`(10초)을 붙인다. 클라이언트 기본값은 타임아웃이 없어, 호출 하나가 멈추면 작업자 하나뿐인 operator 전체가 멈추고 종료도 안 된다.
  - Watch: 블로킹 스트림이라 종류마다 `threading.Thread` 하나에서 돌린다(아래 "Watch 설계").
- **server-side apply**: `kubernetes.dynamic.DynamicClient`의 `server_side_apply(field_manager="k8s-lab-operator", force_conflicts=True)`를 쓴다(설치된 37.0.3에 있음 확인).
- **수량 비교**: `kubernetes.utils.parse_quantity`(Decimal)를 쓴다.

### Watch 설계
| 위치 | 하는 일 |
|---|---|
| `K8sService.watch_once(*, kind, on_event, stop)` | 목록을 받고 그 resourceVersion부터 Watch해 스트림이 끝날 때까지 **한 번만** 돈다. 결과는 정상 종료(서버 timeout), `K8sWatchExpired`(410), 연결 실패 예외 중 하나다 |
| `OperatorService`의 Watch 스레드 함수 | `watch_once`를 되풀이한다. 정상 종료면 바로, 실패하면 백오프만큼 `stop.wait(delay)`로 잔 뒤 다시 한다. 410이면 대기 없이 다시 하고 resync를 요청한다. 이벤트를 받으면 백오프를 리셋한다 |
| `OperatorService`의 dispatcher 코루틴 | 스레드가 넘긴 `WatchEvent`를 job ID로 바꿔 작업 큐에 넣는다. ResourceQuota는 DB 조회(`find_active_ids_by_owner`)가 필요해 스레드가 아니라 여기서 한다. DB 실패는 로그만 |

- **`timeout_seconds`를 꼭 넘긴다(300초).** 넘기지 않으면 37.0.3의 `Watch.stream`이 안에서 끝없이 다시 연결해 스트림이 끝나지 않고, `stop`을 확인할 기회가 없다. 넘기면 410 `ERROR` 이벤트도 바로 `ApiException(410)`이 되어 예외로 오는 410과 같은 경로가 된다(리뷰어가 소스 확인).
- 정상 종료 뒤에는 목록을 다시 받지 않고 마지막 resourceVersion으로 이어 붙인다. 그 값은 `watch_once`가 돌려준다.
- 읽기 타임아웃(`_request_timeout`)은 `timeout_seconds`보다 길게(330초) 둔다. 반쯤 끊긴 연결을 알아채기 위해서다.
- `allow_watch_bookmarks=True`를 넘기고, BOOKMARK 이벤트는 job ID로 바꾸지 않고 버린다. 그 `object`는 역직렬화되지 않은 dict라 `.metadata`에 접근하면 깨진다.
- 스레드와 이벤트 루프 사이: 종료 신호는 `threading.Event`다(`asyncio.Event`는 스레드 안전하지 않다). 이벤트는 `loop.call_soon_threadsafe(event_queue.put_nowait, event)`로 넘기고, 루프가 닫힌 뒤의 `RuntimeError`는 무시한다(종료 중).

## 변경 파일

### `src/schemas/`
- `job_response.py`: `reason`의 타입을 `JobFailureReason | None`으로 바꿔 OpenAPI에 값 목록을 드러낸다. 설명과 example 갱신.

### `src/models/`
- `job_models.py`: `JobFailureReason`(StrEnum, SPEC 코드 5개) 추가. `Job.reason`의 타입을 이것으로 바꾼다.
- `k8s_observations.py`(새 파일): `K8sService`가 돌려주는 관찰 모델(frozen dataclass). 쿠버네티스 객체 대신 판단에 필요한 값만 담는다. DB 문서가 아니라 `<도메인>_models.py`로 짓지 않고, 내용으로 이름 짓는 예외 규칙(`k8s_names.py`와 같은)을 따른다.
  - `PodObservation`: 종료 중 여부, phase, Ready 여부, 컨테이너 대기 사유 목록, `PodScheduled` 조건(상태·사유·전환 시각), requests 합(CPU·메모리)
  - `ReplicaSetObservation`: `spec.replicas`, `ReplicaFailure` 조건 메시지(없으면 None)
  - `QuotaObservation`: `status.hard`·`status.used`(수량 문자열 dict). status가 비어 있으면 None
  - `ApplyResult`: 성공 / 거절(`JobFailureReason`)
  - `WatchEvent`: 종류, 네임스페이스, `job-id` 라벨(없으면 None). Watch 콜백이 받는 값이다

### `src/repository/`
- `job_repository.py`: operator용 조회·갱신을 더한다. 모두 `_to_object_id`를 거친다.
  - `find_by_id(job_id) -> Job | None`: 소유자·삭제 여부와 상관없이 읽는다(삭제됐는지는 서비스가 본다).
  - `find_active_ids() -> list[str]`: resync용. 조건 `_NOT_DELETED`.
  - `find_active_ids_by_owner(owner_id) -> list[str]`: ResourceQuota 이벤트용.
  - `find_changed_since(since) -> list[tuple[str, datetime]]`: 폴링용. `updated_at > since`인 문서의 ID와 `updated_at`만 읽는다(projection).
  - `max_updated_at() -> datetime | None`: 폴링 기준 시각의 시작값.
  - `update_status(*, job_id, status, reason) -> bool`: 조건 `{_id, is_deleted: false}`, `$set`으로 `status`·`reason`만. `updated_at`은 바꾸지 않는다.
  - `ensure_indexes`: `idx_updated_at` 추가.

### `src/services/`
- `job_status.py`(새 파일, 순수 함수):
  - `is_alive(pod)`, `has_ready_pod(pods)`
  - `decide_replicas(*, desired_state, pods, quota, template_requests) -> ReplicasDecision`: SPEC "replicas 결정" 표. 결과는 replicas 수와 종류(띄움 / 대기 / 한도 보류).
  - `pod_failure_reason(*, pods, replica_sets, now, unschedulable_timeout) -> JobFailureReason | None`: SPEC "Pod 실패 신호" 표(위쪽 우선).
  - `compute_status(*, desired_state, apply_result, deferred, replicas_decision, pods, failure_reason) -> tuple[JobStatus, JobFailureReason | None]`: SPEC "상태 계산" 표 8행.
- `tenant_manifests.py`(새 파일, 순수 함수): `build_tenant_manifests(*, owner_id, settings) -> list[dict]`. Namespace → ResourceQuota → LimitRange → NetworkPolicy 순서. LimitRange 값은 `SIZE_PRESETS`에서 만든다.
- `k8s_service.py`: 지금은 빈 클래스다. 다음을 채운다.
  - `apply(manifest) -> None`: server-side apply. 응답을 내부 예외로 바꾼다(아래 표). `DynamicClient`의 예외는 `ApiException`의 하위 클래스라 `status`·`body`로 분류한다.
  - `get_labels(*, kind, namespace, name) -> dict[str, str] | None`: 이름 충돌 확인용. 404면 None. 충돌 판단은 `reconcile_service`가 한다.

  | 응답·예외 | 내부 예외 |
  |---|---|
  | 400, 422, 403이고 메시지에 `exceeded quota` | `K8sRejectedError(reason)` |
  | 5xx, 409, 429, 404, 403이고 메시지에 `being terminated`·`status unknown for quota` | `K8sTransientError` |
  | `urllib3`의 `MaxRetryError`·`ProtocolError`·`ReadTimeoutError`·`NewConnectionError` (ApiException이 아님) | `K8sTransientError` |
  | 그 밖의 403, 401 | `K8sPermissionError` |

  - `list_job_pods(*, namespace, job_id)`, `list_job_replica_sets(...)`, `get_user_quota(namespace)`: 관찰 모델로 바꿔 돌려준다.
  - `watch_once(*, kind, resource_version, on_event, stop) -> str`: 위 "Watch 설계". Pod·ReplicaSet·ResourceQuota 전체 네임스페이스. `resource_version`이 없으면 목록부터 받는다. 마지막 resourceVersion을 돌려준다. 스레드에서 도는 동기 메서드다.
- `reconcile_service.py`(새 파일): `ReconcileService(job_repository, k8s, clock, settings)`.
  - `reconcile(job_id) -> None`: SPEC "처리 흐름". `K8sTransientError`·`K8sPermissionError`는 상태를 바꾸지 않고 로그만, 모델 검증 실패는 건너뛰고 로그.
  - 네임스페이스 준비 기억(`set[str]`)과 `forget_tenants()`(resync 시작 때 호출).
  - Deployment 매니페스트는 저장값을 복사해 `spec.replicas`만 바꾼다(저장된 `resources`는 수정하지 않는다).
- `operator_service.py`(새 파일): `OperatorService(reconcile_service, job_repository, k8s, settings, clock)`.
  - `run(stop: threading.Event)`: 작업자 하나, 폴링 루프, resync 루프, dispatcher, Watch 스레드 세 개를 띄우고 `stop`이 서면 정리한다. 루프 쪽은 주기마다 `stop`을 확인한다.
  - 폴링 기준 시각과 `(ID, updated_at)` 기억(SPEC "DB 폴링의 기준 시각").
  - Watch 스레드 함수와 dispatcher는 위 "Watch 설계". 재연결 백오프는 `core/backoff.py`.

### `src/core/`
- `operator_settings.py`(새 파일): SPEC "설정" 환경 변수를 읽어 검증하는 `OperatorSettings`(frozen dataclass)와 `load_operator_settings()`. `auth_settings.py`와 같은 방식. 틀리면 `RuntimeError`(기동 실패). 수량은 `parse_quantity`로 검증한다.
- `k8s_client.py`(새 파일): in-cluster 설정이 있으면 그것을, 없으면 kubeconfig를 읽어 `ApiClient`를 만든다. 읽지 못하면 기동 실패.
- `work_queue.py`(새 파일): job ID 중복 제거 큐(asyncio). 처리 중에 다시 들어오면 끝난 뒤 한 번 더. 외부 의존이 없는 인프라라 `core/`에 둔다.
- `backoff.py`(새 파일): 지수 백오프(1초 → 최대 60초, 리셋). 대기 시간 계산만 하고 잠은 호출하는 쪽이 잔다(테스트에서 시간을 기다리지 않게).
- `dependencies.py`: `build_k8s_service`, `build_reconcile_service`, `build_operator_service` 추가.

### `src/operator_main.py` (새 파일)
- 설정 → MongoDB → 인덱스 → 쿠버네티스 클라이언트 → `OperatorService.run`. 실행은 `uv run python -m src.operator_main`.
- SIGTERM·SIGINT에 `stop`을 세운다. 처리 중인 job을 끝내고 종료한다. Watch 스레드는 daemon이라 기다리지 않는다.
- 로그는 표준 `logging`. 쿠버네티스 메시지 원문은 여기(로그)에만 남는다.

### 테스트
| 파일 | 확인 |
|---|---|
| `tests/test_job_status.py` | 상태 표 8행, replicas 표 5행(종료 중 Pod 몫, status 비어 있음, Evicted 제외), 실패 신호 표의 각 행과 우선순위, `unschedulable` 시간 경계, `status unknown for quota` 제외, 수량 비교(키 없음, Decimal) |
| `tests/test_tenant_manifests.py` | 네 리소스의 이름·라벨, Quota 값, LimitRange가 프리셋과 맞음, NetworkPolicy `from`이 한 항목(AND)이고 `kubernetes.io/metadata.name` 사용 |
| `tests/test_reconcile_service.py` | 가짜 저장소·가짜 `K8sService`로 처리 흐름: 삭제된 job은 아무것도 안 함, 이름 충돌이면 apply 안 함, stopped면 replicas 0, Deployment `spec.replicas`가 결정값으로 apply됨, Quota는 running이고 살아 있는 Pod가 없을 때만 읽음, 거절이면 뒤 리소스 apply 안 함·`failed`, 일시적 오류·권한 오류는 상태 그대로, 값이 같으면 쓰지 않음, 네임스페이스 준비 기억과 실패 시 기억 안 함, 저장된 `resources`를 바꾸지 않음 |
| `tests/test_operator_service.py` | 폴링 기준 시각(시작값, 5초 겹침, 같은 `(ID, updated_at)` 다시 안 넣음), resync가 기억을 비우고 전체를 넣음, Watch 이벤트 → job ID, ResourceQuota 이벤트 → 유저 job 전체, 처리 중 예외가 다른 job을 막지 않음 |
| `tests/test_work_queue.py`, `tests/test_backoff.py` | 중복 제거·처리 중 재등록, 대기 시간 증가·상한·리셋 |
| `tests/test_k8s_service.py` | 가짜 `ApiException`·`urllib3` 예외로 내부 예외 분류표 전체, 쿠버네티스 객체 → 관찰 모델 변환, 모든 호출에 `_request_timeout`이 붙음. `watch_once`를 가짜 `Watch`로: 410이 예외로 오든 이벤트로 오든 `K8sWatchExpired`, BOOKMARK 무시, 마지막 resourceVersion을 돌려줌, `timeout_seconds`·`allow_watch_bookmarks`를 넘김 |
| `tests/test_operator_service.py`(Watch 부분) | 스레드 함수: 실패하면 백오프 증가, 이벤트를 받으면 리셋, 정상 종료면 같은 resourceVersion으로 바로 다시, 410이면 대기 없이 목록부터 다시와 resync 요청, `stop`이 서면 빠져나옴. dispatcher: ResourceQuota 이벤트의 DB 실패가 루프를 멈추지 않음 |
| `tests/test_operator_settings.py` | 기본값, 형식 오류·0 이하 기동 실패 |
| `tests/integration/test_job_repository.py` | 새 조회·갱신을 실제 MongoDB로: `update_status`가 삭제된 job을 바꾸지 않음, `updated_at`을 바꾸지 않음, `find_changed_since` 경계 |
| `tests/cluster/test_k8s_service.py`(새, 마커 `cluster`) | k3d에 붙어 apply·이름 충돌 확인·관찰·Quota 거절 분류를 실제로 확인. 기본 `pytest`와 `-m integration`에서 빠지고 `-m cluster`로 돈다 |

- **cluster 마커를 따로 두는 이유**: `K8sService`는 쿠버네티스 응답의 모양(메시지, 상태 코드)에 기대는 분류가 많다. SPEC 작성 중 실측으로 가정이 두 번 틀렸다(Deployment 조건, 재시도 간격). 가짜로만 확인하면 같은 실수가 남는다.

## 데이터 변경
| 항목 | 내용 |
|---|---|
| 컬렉션 | 없음 |
| 필드 | `jobs.reason`의 값을 고정 코드로 제한. 지금까지 operator가 없어 저장된 값은 모두 null이라 마이그레이션이 필요 없다 |
| 인덱스 | `jobs`에 `idx_updated_at`(`updated_at` 오름차순, 유니크 아님). 2초마다 도는 폴링이 전체를 훑지 않게 한다. 삭제된 문서도 대상이라 부분 인덱스로 두지 않는다 |

## 외부 의존성
- 새 패키지 없음. `kubernetes`(37.0.3)는 이미 의존성에 있다.
- 쿠버네티스 API: SPEC "의존 리소스".
- `pyproject.toml`: pytest 마커 `cluster` 추가, 기본 실행에서 제외(`-m 'not integration and not cluster'`).

## 문서 갱신
- `README.md`: operator 실행 방법(k3d 클러스터 만들기, `uv run python -m src.operator_main`), 환경 변수 표에 SPEC "설정" 추가, `cluster` 테스트 실행 방법. API 표 변경 없음.
- `backend/CLAUDE.md` 고유 모듈: 새 모듈과 "판단은 순수 함수 모듈에만, 쿠버네티스 객체는 `k8s_service.py` 밖으로 내보내지 않는다".
- `docs/overview.md` 3장 "구현 방침": operator 엔트리포인트 확정.
- `docs/design-notes.md`: 변경 감지 세 방법 비교(폴링 선택), ReplicaSet 재시도 간격과 operator 한도 확인(실측 129초 → 1초), 상태를 매번 다시 계산하는 방식, Deployment 조건 대신 ReplicaSet 조건. 이력서 요약.
- `docs/roadmap.md` 완료 표시.

## 리스크 / 확인할 것
- **Watch 스레드 종료**: 블로킹 스트림이라 `stop`에 바로 반응하지 않는다. daemon 스레드로 두고 프로세스 종료에 맡긴다. 스트림이 끝날 때(최대 300초)와 백오프 대기 중(`stop.wait`)에는 바로 반응한다.
- **종료가 멈추지 않게**: `asyncio.run`은 종료할 때 기본 스레드 풀을 기다린다. 일반 호출에 타임아웃(10초)이 있으므로 길어도 그만큼만 기다린다.
- **동기 클라이언트와 스레드 풀**: `asyncio.to_thread`의 기본 풀을 Watch 스레드와 나누기 위해 Watch는 `threading.Thread`로 따로 띄운다. 작업자가 하나라 apply·조회가 동시에 몰리지 않는다.
- **`DynamicClient` 초기화**: 생성할 때 API discovery를 한다(수백 ms). 프로세스 시작 때 한 번만 만든다.
- **NetworkPolicy와 테스트 Pod**: cluster 테스트는 자체 네임스페이스를 만들고 지운다. 실제 유저 네임스페이스(`user-*`)를 건드리지 않는다.

# Domain: job

## 설명
job은 유저 한 명의 JupyterLab 실습 환경 하나다.
- `api-job-*` 기능이 이 도메인의 생성·삭제 로직을 호출한다.
- operator는 job 문서에 저장된 매니페스트를 클러스터에 반영한다.

## 모델

### job 문서 (MongoDB `jobs`)
| 필드 | 타입 | 설명 | 정하는 쪽 |
|---|---|---|---|
| `_id` | ObjectId | insert 전에 만든다. 매니페스트의 `job-id` 라벨에 쓴다 | 서버 |
| `owner_id` | str | 유저 ID 형식(`CLAUDE.md` "유저 ID") | 호출자 |
| `namespace` | str | `user-{owner_id}` | 서버 |
| `name` | str | DNS-1035 label, 1~30자 | 유저 |
| `type` | str | `notebook` | 서버 |
| `template` | object | `{size}`. size는 `small`, `medium`, `large` 중 하나 | 유저 |
| `resources` | list[object] | 매니페스트 원본. PVC, Deployment, Service 순서. 라벨 키의 점(`.`)이 필드 이름에 들어가므로 경로로 조회·부분 수정하지 않고 통째로만 읽고 쓴다 | 서버 |
| `slot` | int | 0~9. 개수 제한용 번호 | 서버 |
| `desired_state` | str | `running` 또는 `stopped`. 생성 시 `running` | 유저(이후 기능) |
| `status` | str | `pending`, `running`, `stopped`, `failed`. 생성 시 `pending` | operator |
| `reason` | str 또는 null | 실패 사유 | operator |
| `is_deleted` | bool | soft delete 여부 | 서버 |
| `created_at`, `updated_at` | datetime | UTC, 밀리초 | 서버 |
| `deleted_at` | datetime 또는 null | UTC, 밀리초 | 서버 |

### 인덱스
| 키 | 조건 | 지키는 규칙 |
|---|---|---|
| `(owner_id, slot)` 유니크 | `is_deleted: false`인 문서만 | 유저당 10개 제한 |
| `(owner_id, name)` 유니크 | `is_deleted: false`인 문서만 | 이름 중복 금지 |

삭제된 문서는 두 인덱스에서 빠지므로, 삭제하면 슬롯과 이름이 바로 반환된다.

### 크기 프리셋
CPU·메모리는 requests와 limits를 같은 값으로 둔다. 과금 단위와 실제 할당을 맞추기 위해서다.

| size | CPU | 메모리 | 저장 용량 |
|---|---|---|---|
| `small` | 500m | 1Gi | 5Gi |
| `medium` | 1 | 2Gi | 10Gi |
| `large` | 2 | 4Gi | 20Gi |

## 매니페스트 (notebook)

### 공통
- 세 리소스 모두 이름은 job의 `name`, 네임스페이스는 job의 `namespace`다.
- 라벨: `app.kubernetes.io/managed-by: k8s-lab-operator`, `job-id: <_id>`.

### PVC
- 접근 모드 RWO, 용량은 프리셋의 저장 용량, StorageClass는 클러스터 기본값.
- 노트북을 중지해도 작업 파일이 남도록 하기 위한 것이다.

### Deployment
- replicas 1, 업데이트 방식 `Recreate`. RWO PVC는 한 Pod만 붙을 수 있어서 이전 Pod가 내려간 뒤 새 Pod를 띄운다.
- selector는 `job-id` 라벨.
- 컨테이너
  - 이미지: 서버가 정한 JupyterLab 이미지 하나. 태그를 고정하고 `latest`나 태그 없는 참조는 쓰지 않는다.
  - 포트: 8888.
  - 리소스: 프리셋의 CPU·메모리.
  - 볼륨: PVC를 `/home/jovyan/work`에 마운트.
  - readinessProbe: `GET /api` (포트 8888). 이 경로는 토큰 없이 응답한다.
- 보안 설정
  - Pod: `runAsNonRoot: true`, `runAsUser: 1000`, `fsGroup: 100`, `seccompProfile: RuntimeDefault`, `automountServiceAccountToken: false`(유저 코드가 도는 Pod에 쿠버네티스 API 토큰을 넣지 않는다)
  - 컨테이너: `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]`

### Service
- 타입 ClusterIP, 포트 8888 → 8888, selector는 `job-id` 라벨.

## 상태
값만 정의한다. 상태 전이 규칙은 `component-operator-reconcile`에서 만든다.

## 비즈니스 규칙
- 삭제되지 않은 job은 유저당 10개까지다. 동시 요청에서도 넘지 않는다.
- 삭제되지 않은 자기 job끼리는 이름이 겹칠 수 없다.
- 삭제된 job의 이름과 슬롯은 다시 쓸 수 있다.
- 이름·유저 ID·이미지 참조의 형식 규칙은 `models/k8s_names.py`에만 정의한다.

## 비즈니스 로직

### 매니페스트 생성 — `services/job_templates.py` (순수 함수)
**`build_notebook_manifests(job_id, namespace, name, template) → list[dict]`**
- 위 "매니페스트" 절의 PVC, Deployment, Service를 순서대로 만든다.
- 이미지 참조가 형식 규칙(고정 태그)을 어기면 예외를 던진다. 서버 상수 실수를 잡기 위한 것이다.

### job 생성 — `JobService.create_job(owner_id, name, template) → Job`
1. 삭제되지 않은 job이 쓰고 있는 슬롯을 읽는다. 빈 슬롯이 없으면 `JOB_LIMIT_EXCEEDED`.
2. 빈 슬롯을 작은 번호부터 하나씩 골라 insert를 시도한다.
   - 슬롯이 충돌하면(다른 요청이 먼저 가져감) 다음 빈 슬롯으로 넘어간다.
   - 이름이 충돌하면 `JOB_NAME_DUPLICATED`.
3. 빈 슬롯을 모두 시도해도 실패하면 `JOB_LIMIT_EXCEEDED`.

### job 삭제 — `JobService.delete_job(owner_id, job_id) → None`
- 조건 `{_id, owner_id, is_deleted: false}`로 문서 하나를 찾아 `is_deleted=true`, `deleted_at`, `updated_at`을 한 번에 갱신한다.
- 맞는 문서가 없으면 `JOB_NOT_FOUND`.

### 입력 검증
- 이름, size, owner_id의 형식은 입력 모델(Pydantic)이 검증한다.
- 서비스는 검증을 통과한 값만 받는다.

## 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 삭제되지 않은 job이 이미 10개 | `JOB_LIMIT_EXCEEDED` | 400 |
| 삭제되지 않은 자기 job에 같은 이름이 있음 | `JOB_NAME_DUPLICATED` | 400 |
| 삭제 대상이 없음, 남의 것, 이미 삭제됨, 잘못된 ID | `JOB_NOT_FOUND` | 404 |
| 이름·size·owner_id 형식 오류 | 입력 모델 검증 에러 | 첫 API 기능의 422 → 400 변환이 처리 |
| DB 실패·타임아웃 | — | 500 (전역 핸들러) |

### 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 유저가 빈 슬롯보다 많이 동시에 생성 | 빈 슬롯 수만큼만 성공, 나머지는 `JOB_LIMIT_EXCEEDED` |
| 같은 이름으로 동시에 생성 | 하나만 성공, 나머지는 `JOB_NAME_DUPLICATED`. 마지막 빈 슬롯을 두고 겹치면 `JOB_LIMIT_EXCEEDED`일 수 있다(둘 다 400) |
| 같은 job을 동시에 삭제 | 하나만 성공, 나머지는 `JOB_NOT_FOUND` |
| 생성 도중 다른 요청이 남은 빈 슬롯을 가져가고, 또 다른 요청이 job을 삭제해 슬롯이 빔 | `JOB_LIMIT_EXCEEDED`일 수 있다. 사용 중 슬롯은 한 번만 읽으므로 그 뒤에 빈 슬롯은 시도하지 않는다. 다시 요청하면 성공한다(허용) |

## 의존 리소스
- MongoDB `jobs` 컬렉션. 클러스터에는 접근하지 않는다.
- `core/dependencies.py`가 DB → `JobRepository` → `JobService` 순서로 조립한다.
- lifespan: 시작할 때 DB 연결과 인덱스 생성, 종료할 때 연결 정리.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-job-*` | 라우터는 `JobService`만 호출한다. 입력 형식 오류는 첫 API 기능에서 422 → 400 변환을 넣어 처리한다 |
| operator | `resources`를 순서대로 apply한다. `desired_state=stopped`면 Deployment replicas를 0으로 둔다. 삭제할 때는 PVC까지 지운 뒤 정리 완료로 표시한다 |
| metering | 단가 기준 프리셋은 `template.size`다 |
| `domain-job-notebook` | 접속 URL 호스트는 이름이 30자 이하라는 전제로 만든다 |

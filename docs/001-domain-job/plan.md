# PLAN: domain-job

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- 없음. 이 기능에는 라우터가 없다.

### `src/models/`
- **`k8s_names.py`** (새 파일): 형식 규칙을 모은 모듈.
  - `is_user_id`, `is_job_name`(DNS-1035, 1~30자), `is_image_ref`(태그 필수, `latest` 금지)
  - `validate_image_ref`: 틀리면 `ValueError`
  - Pydantic 타입 `UserId`, `JobName`(`Annotated` + 검증기). 이후 요청 스키마도 이 타입을 쓴다.
  - `namespace_for(owner_id) → "user-{owner_id}"`
- **`job_models.py`** (새 파일): job 도메인 모델.
  - enum: `JobType`, `JobSize`, `DesiredState`, `JobStatus`
  - `SIZE_PRESETS`: size별 CPU·메모리·저장 용량
  - `NotebookTemplate(size)`
  - `Job`: `jobs` 문서 모델. `owner_id: UserId`, `name: JobName`이라 만들 때 형식이 다시 검증된다.
  - `id`는 `str`(ObjectId 16진수 24자)로 다룬다. ObjectId 변환은 저장소에서만 한다.

### `src/repository/`
- **`job_repository.py`** (새 파일): `JobRepository(db)`
  - `new_id() → str`: 새 job ID. 매니페스트 라벨에 쓰려고 insert 전에 만든다.
  - `Job` → 문서 변환에서 `id`(str)를 `_id`(ObjectId)로 바꾼다. 읽는 방향 변환은 읽기 기능(`api-job-get` 등)에서 추가한다.
  - 내부 예외 `JobSlotConflictError`, `JobNameConflictError`를 이 모듈에 정의한다. `MyApiError`가 아니며, 서비스가 import해서 잡는다.
  - `ensure_indexes()`: 부분 유니크 인덱스 두 개를 이름을 붙여 만든다(`uniq_owner_slot`, `uniq_owner_name`).
  - `find_used_slots(owner_id) → set[int]`
  - `insert(job)`: `DuplicateKeyError`를 어느 인덱스에서 났는지 보고 `JobSlotConflictError` 또는 `JobNameConflictError`로 바꿔 던진다.
  - `soft_delete(owner_id, job_id, now) → bool`: 조건부 `update_one`. 갱신했으면 `True`.

### `src/services/`
- **`job_templates.py`** (새 파일, 순수 함수)
  - 상수 `NOTEBOOK_IMAGE = "quay.io/jupyter/minimal-notebook:2026-12-07"`
  - `build_notebook_manifests(job_id, namespace, name, template) → list[dict]`: PVC, Deployment, Service.
- **`job_service.py`** (새 파일): `JobService(repository, clock)`. 시계도 생성자로 받는다(현재 시각은 입력만으로 정해지지 않으므로 주입 대상).
  - `create_job(owner_id, name, template) → Job`: SPEC의 슬롯 순회 로직.
  - `delete_job(owner_id, job_id) → None`: 잘못된 ID는 저장소가 `False`로 돌려주고, 서비스는 `False`를 `JOB_NOT_FOUND`로 바꾼다(서비스는 bson을 모른다).

### `src/core/` / `src/main.py`
- **`core/clock.py`** (새 파일): `Clock` Protocol(`now() → datetime`)과 `SystemClock`. UTC 현재 시각을 밀리초로 잘라 돌려준다. 테스트는 고정 시각을 돌려주는 가짜 시계를 주입한다.
- **`core/exception/my_exception.py`**: `ErrorEnum`에 `JOB_LIMIT_EXCEEDED`, `JOB_NAME_DUPLICATED`(400), `JOB_NOT_FOUND`(404) 추가.
- **`core/dependencies.py`** (새 파일): `get_db`(app.state에서 꺼냄. `core/db/mongodb.py`의 `get_database(client)`와 구분) → `get_job_repository` → `get_job_service`(`SystemClock` 조립).
- **`main.py`**: lifespan 추가. 시작할 때 Mongo 클라이언트를 만들어 `app.state`에 두고 `ensure_indexes()`를 호출한다. 종료할 때 연결을 닫는다.

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/test_k8s_names.py` | 이름·유저 ID·이미지 참조 규칙의 경계값(길이 30/31, 대문자, 숫자로 시작, `latest`, 태그 없음) |
| `tests/test_clock.py` | `SystemClock`이 UTC이고 마이크로초가 1000의 배수(밀리초 절삭) |
| `tests/test_job_templates.py` | 세 리소스의 순서, 라벨, 네임스페이스, 프리셋 값, 보안 설정, readinessProbe, PVC 마운트. 이미지 상수를 `latest`로 바꾸면 `ValueError` |
| `tests/test_job_service.py` | 가짜 저장소·가짜 시계로: 생성 정상, 10개 초과, 이름 중복, 슬롯 충돌 후 다음 슬롯, 빈 슬롯이 모두 충돌하면 `JOB_LIMIT_EXCEEDED`, 삭제 정상, 삭제 404(없음·잘못된 ID) |
| `tests/integration/test_job_repository.py` | 실제 MongoDB로 저장소 단위: 충돌 종류 구분(슬롯·이름), `soft_delete` 조건(남의 job·이미 삭제된 job이면 `False`), 삭제 후 이름·슬롯 재사용 |
| `tests/integration/test_job_service.py` | 실제 MongoDB + 서비스: 동시 생성 20개 중 10개만 성공, 같은 이름 동시 생성 1개만 성공, 같은 job 동시 삭제 1개만 성공 |

- `pyproject.toml`: `markers = ["integration: ..."]`, `addopts = "-m 'not integration' --import-mode=importlib"`. 통합 테스트는 `uv run pytest -m integration`으로 따로 돌린다(경로만 주면 모두 제외되므로 `-m`이 꼭 필요). importlib 모드는 `tests/`와 `tests/integration/`에 같은 이름의 `test_job_service.py`가 있어도 충돌하지 않게 한다.
- 통합 테스트 격리
  - 테스트 전용 DB `k8s_lab_test`를 쓴다(환경 변수 `MONGODB_TEST_URL`, 기본 localhost).
  - 테스트마다 fixture가 비동기 클라이언트를 새로 만들고(이벤트 루프가 테스트마다 바뀌므로), 컬렉션을 비운 뒤 인덱스를 만든다.

### 문서
- 루트 `README.md` backend 섹션: 통합 테스트 실행 방법(MongoDB 띄우기, 명령).
- `backend/CLAUDE.md` "고유 모듈": `k8s_names.py`(형식 규칙 단일 정의), `job_templates.py`(타입 추가 시 함께 고칠 곳), `clock.py`, `dependencies.py`, `job_repository.py`.

## 데이터 변경
| 항목 | 내용 |
|---|---|
| 컬렉션 | `jobs` 새로 생성 |
| 필드 | SPEC "job 문서" 표 |
| 인덱스 | `uniq_owner_slot`: `(owner_id, slot)` 유니크, 부분 필터 `{is_deleted: false}` |
| | `uniq_owner_name`: `(owner_id, name)` 유니크, 부분 필터 `{is_deleted: false}` |
| 기존 데이터 | 없음(새 컬렉션) |

## 외부 의존성
- 새 패키지 없음. `pymongo`(`bson` 포함)만 쓴다.
- 컨테이너 이미지: `quay.io/jupyter/minimal-notebook:2026-12-07`. 날짜 태그라 내용이 바뀌지 않는다.
- 통합 테스트에 로컬 MongoDB가 필요하다(예: `docker run -d -p 27017:27017 mongo:8`). README에 적는다.

## 리스크 / 확인할 것
- **어느 인덱스에서 충돌했는지 구분**: `DuplicateKeyError.details`의 `keyPattern`으로 판단하고, 없으면 에러 메시지의 인덱스 이름으로 판단한다. 슬롯과 이름이 함께 충돌하면 MongoDB는 슬롯 쪽만 알려 준다(MongoDB 8에서 확인). 보통은 다음 슬롯에서 이름 충돌이 드러나지만, 그 슬롯이 마지막 빈 슬롯이었다면 `JOB_LIMIT_EXCEEDED`로 끝난다. 둘 다 맞는 거절(400)이라 그대로 둔다.
- **lifespan이 MongoDB에 의존**: 앱을 띄울 때 MongoDB가 없으면 인덱스 생성에서 실패한다. 스모크 테스트(`TestClient(app)`)는 lifespan을 돌리지 않아 영향이 없다.
- **매니페스트 키의 점(`.`)**: `app.kubernetes.io/managed-by` 같은 라벨 키가 `resources` 안에 필드 이름으로 저장된다. 저장은 문제없지만(MongoDB 5.0+, pymongo 4는 키 검사 안 함) 이 키로 조회하기는 어렵다. `resources`는 저장·반환만 하고 조회 조건으로 쓰지 않는다.
- **PVC 쓰기 권한**: k3s 기본 StorageClass(local-path)에서 `fsGroup: 100`으로 jovyan이 쓸 수 있는지는 operator 기능에서 실제 클러스터로 확인한다.

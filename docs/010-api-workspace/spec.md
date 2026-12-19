# SPEC: api-workspace

로그인한 유저가 자기 workspace를 만들고, 목록과 상세를 보고, 지우는 API 네 개다. 원하는 상태는 `Workspace` CR에 두고 저장소(`WorkspaceRepository`, `TenantRepository`)로 다룬다. job API(`004`~`007`)의 입력 규칙, 검사 순서, 404 규칙을 그대로 옮기고, 저장소가 바뀌어 달라지는 점만 새로 정한다.

## 공통

### 응답 `WorkspaceResponse`
| 필드 | 타입 | 설명 |
|---|---|---|
| `name` | str | workspace 이름(CR 이름). 유저 안에서 유일한 식별자 |
| `type` | str | `notebook` |
| `size` | str | `small`, `medium`, `large` |
| `desired_state` | str | 원하는 상태(`running`, `stopped`). CR `spec.desiredState`를 소문자로 |
| `status` | str | 관찰된 상태(`pending`, `running`, `stopped`, `failed`, `deleting`). 아래 "상태 계산" |
| `reason` | str 또는 null | 실패 사유 코드. `failed`일 때만 값이 있다 |
| `url` | str 또는 null | 접속 URL(CR `status.url`). `api-workspace-access`에서 더했다. 노트북 토큰은 상세에만 있다(`docs/014-api-workspace-access/spec.md`) |
| `created_at` | datetime | CR 생성 시각(UTC, `ResponseDatetime`). 쿠버네티스가 초 단위로 주므로 밀리초는 항상 `.000`이다 |

- job 응답에서 `id`와 `updated_at`이 빠진다.
  - `id`: 이름이 식별자다(PRD "규칙").
  - `updated_at`: CR에는 마지막 변경 시각이 없다. `managedFields`의 시각은 operator의 status 쓰기에도 바뀌어 "유저가 바꾼 시각"이 아니다. 콘솔은 상태 폴링으로 충분하다.
- 네임스페이스, `uid`, `generation`, `observedGeneration`은 내부 값이라 담지 않는다.

### 상태 계산
| CR | `status` |
|---|---|
| 정리 중(`deletionTimestamp` 있음) | `deleting`(phase와 상관없이) |
| `status.phase`가 없음(operator가 아직 안 씀) | `pending` |
| 그 밖 | `status.phase`를 소문자로 |

- `deleting`은 응답 전용 값이다. CRD의 phase enum(`WorkspacePhase`)에는 넣지 않는다.
- 응답 상태 타입 `WorkspaceStatusValue`는 `schemas/`에 `StrEnum` 하나로 두고, `WorkspacePhase` 값을 소문자로 바꾼 것에 `deleting`을 더해 만든다(값을 두 번 적지 않는다). 응답 `status`와 목록 `status` 쿼리가 같은 타입을 써서 OpenAPI enum에 다섯 값이 모두 보인다.
- 응답의 `type`·`size`·`desired_state`도 enum으로 둬서 OpenAPI에 값 목록이 보이게 한다. `desired_state`는 `WorkspaceDesiredState`를 소문자로 바꾼 응답용 enum이다.
- `reason`은 phase가 `Failed`일 때만 내보낸다. 정리 중이면 phase가 `Failed`여도 `deleting`이고 `reason`은 null이다.

### 이름 규칙
- 이름은 `WorkspaceName`(DNS-1035 label, 1~30자)이다. job 이름과 같은 규칙이다.
- 요청 검증 에러 표의 `name`은 `WORKSPACE_INVALID_NAME`으로 바꾼다(`JOB_INVALID_NAME`을 없앤다). 메시지는 `WORKSPACE_NAME_RULE`이다.
- 경로의 이름(`{name}`)에는 길이·패턴 제약을 걸지 않는다. 걸면 400이 나서 "잘못된 이름도 404" 규칙이 깨진다(`api-job-get`과 같은 이유). 서비스가 `is_workspace_name`으로 먼저 보고, 틀리면 쿠버네티스를 부르지 않고 404로 끝낸다. 이상한 문자열이 API 서버 경로에 들어가지 않게 하기 위해서다.

### 검사 순서
job API와 같다(`docs/004-api-job-create/spec.md` "검사 순서").
- body JSON 파싱 → 현재 유저(401) → 필드·쿼리 검증(400) 순이다.
- 현재 유저 의존성에는 쿠버네티스를 붙이지 않는다(`backend/CLAUDE.md`). 클러스터가 죽어도 401은 401이다.

### 공통 에러
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
| 쿠버네티스 연결 실패·타임아웃·5xx, 권한 없음(RBAC 403), 예상 밖 4xx | `unknown_error` | 500 |

## API: workspace 생성
- **Method & Path**: `POST /api/v1/workspaces`
- **설명**: `Workspace` CR을 만들고 `201`로 바로 응답한다. 하위 리소스는 operator가 만든다.
- **Request**: header `Authorization: Bearer <access_token>`(필수), body(JSON)

  | 필드 | 타입 | 필수 | 기본값 | 규칙 |
  |---|---|---|---|---|
  | `name` | str | 예 | 없음 | `WorkspaceName` |
  | `type` | str | 예 | 없음 | `notebook`만(`Literal`, `api-job-create`와 같은 이유) |
  | `size` | str | 아니요 | `small` | `WorkspaceSize` |

  - 정의되지 않은 필드(`desired_state`, `owner_id` 등)는 무시한다. 생성 시 `desiredState`는 항상 `Running`이다.
  - 여러 필드가 함께 틀리면 선언 순서(`name` → `type` → `size`)상 첫 필드의 코드 하나만 나간다.
- **Response**: `201`, `WorkspaceResponse`. 만든 직후라 `desired_state=running`, `status=pending`, `reason=null`이다.
- **비즈니스 로직 단계**
  1. `TenantRepository.get(유저 ID)`로 `Tenant`를 읽는다.
     - 없으면 `ensure`로 만들고, 결과와 상관없이 `TENANT_NOT_READY`다(동시 요청이 먼저 만들어 이미 `Ready`일 수도 있지만 한 번 기다리게 해도 문제없다).
     - `Ready`가 아니거나(`Pending`, `Failed`, 아직 status 없음) 지워지는 중이면 `TENANT_NOT_READY`.
  2. `WorkspaceRepository.get(유저 ID, name)`으로 같은 이름을 먼저 본다. 있으면 정리 중이면 `WORKSPACE_NAME_DELETING`, 아니면 `WORKSPACE_NAME_DUPLICATED`이고 생성을 부르지 않는다(아래 "실패한 생성과 Quota").
  3. `WorkspaceRepository.create(owner_id, name, spec={type, size, desiredState=Running})`.
  4. 저장소 예외를 바꾼다.

     | 저장소 예외 | 결과 |
     |---|---|
     | `WorkspaceQuotaExceeded` | `WORKSPACE_LIMIT_EXCEEDED` |
     | `WorkspaceAlreadyExists`(2단계 뒤 같은 이름이 생긴 경합) | 같은 이름을 다시 `get`해서 정리 중이거나 이미 사라졌으면 `WORKSPACE_NAME_DELETING`, 아니면 `WORKSPACE_NAME_DUPLICATED` |
     | `NamespaceNotFound`, `NamespaceTerminating`(새로 추가), `WorkspaceQuotaNotReady` | `TENANT_NOT_READY`(낡은 `Ready`, `component-operator-tenant` 넘김 규칙) |

  5. 만든 CR을 `WorkspaceResponse`로 돌려준다.
- **에러 우선순위**: `Tenant` 준비 → 이름 → 한도다. 이름을 먼저 조회하므로, 이미 10개여도 같은 이름이 있거나 정리 중이면 이름 코드다. 경합으로 2단계를 지나친 경우에만 쿠버네티스 순서(Quota 403이 이름 409보다 먼저)를 따른다.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | `name` 누락·빈 값·31자 이상·대문자·숫자로 시작·`-`로 끝남·공백 | `WORKSPACE_INVALID_NAME` | 400 |
  | `type` 누락·`notebook`이 아님 | `INVALID_PARAMETER` | 400 |
  | `size`가 프리셋이 아님 | `INVALID_PARAMETER` | 400 |
  | body 없음, JSON 깨짐, 객체가 아님, `Content-Type`이 JSON이 아님 | `INVALID_PARAMETER` | 400 |
  | `Tenant`가 없음(다시 만듦), `Ready`가 아님, 지워지는 중 | `TENANT_NOT_READY` | 400 |
  | `Ready`인데 네임스페이스가 없거나 지워지는 중, Quota가 아직 개수를 세지 않음 | `TENANT_NOT_READY` | 400 |
  | 정리 중인 것을 포함해 workspace가 이미 10개 | `WORKSPACE_LIMIT_EXCEEDED` | 400 |
  | 같은 이름이 있음 | `WORKSPACE_NAME_DUPLICATED` | 400 |
  | 같은 이름이 정리 중(또는 409 뒤 조회 사이에 사라짐) | `WORKSPACE_NAME_DELETING` | 400 |
  | `Tenant` 조회·생성 실패, 공통 에러 | `unknown_error` | 500 |

- **의존 리소스**: `CurrentUser`, `TenantRepository`, `WorkspaceRepository`

### 생성 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 유저가 한도보다 많이 동시에 생성 | Quota가 원자적으로 막아 10개까지만 201, 나머지 `WORKSPACE_LIMIT_EXCEEDED` |
| 같은 이름으로 동시에 생성 | 하나만 201(API 서버 이름 유일성), 나머지 `WORKSPACE_NAME_DUPLICATED`. 마지막 한 자리를 두고 겹치면 `WORKSPACE_LIMIT_EXCEEDED`일 수 있다. 이름 조회를 함께 지나친 진 요청은 Quota를 약 5분 쓴다("실패한 생성과 Quota") |
| 다른 유저가 같은 이름 | 둘 다 201(네임스페이스가 다르다) |
| 응답을 못 받은 클라이언트의 재시도 | 첫 요청이 만들었으면 `WORKSPACE_NAME_DUPLICATED`. 멱등 키는 범위 밖 |
| `Tenant`가 없는 유저가 동시에 생성 | `ensure`가 멱등이라 `Tenant` 하나, 모두 `TENANT_NOT_READY` |

### 삭제 직후의 한도
- 쿠버네티스 Quota 사용량은 CR이 사라진 뒤 조금 늦게 줄어든다(`domain-workspace-crd` 실측). 10개에서 하나를 지우고 곧바로 만들면 잠깐 `WORKSPACE_LIMIT_EXCEEDED`가 날 수 있다.
- **받아들인다.** 앱이 개수를 따로 세면 Quota에 맡긴 원자성을 잃는다. 대신 메시지에 "방금 지웠다면 잠시 후 다시"를 넣는다.
- 클러스터 테스트는 지운 직후에 같은 한도에서 다시 만드는 순서로 짜지 않는다.

### 실패한 생성과 Quota
- 이름이 겹쳐 거절된 생성(409)도 Quota 사용량을 1 올린다. Quota admission이 저장보다 먼저 사용량을 올리기 때문이다. 이 값은 Quota 컨트롤러가 다시 셀 때(k3d 실측 약 5분, 기본 동기 주기) 돌아온다. 그래서 9개를 가진 유저가 중복 이름을 한 번 보내면 10번째를 최대 5분 동안 만들 수 없다.
- **생성 전에 이름을 조회해 막는다**(2단계). 요청마다 GET이 하나 늘지만, 흔한 경우(같은 이름 재시도, 정리 중 이름)는 Quota를 건드리지 않는다. 남는 것은 같은 이름의 동시 생성 경합뿐이고, 이는 받아들인다.
- 클러스터 테스트가 확인한다: 9개일 때 중복·정리 중 이름을 보낸 뒤에도 10번째가 바로 만들어진다.

## API: workspace 목록
- **Method & Path**: `GET /api/v1/workspaces`
- **설명**: 자기 workspace를 정리 중인 것까지 모두 최신순으로 돌려준다. 페이지가 없다(최대 10개).
- **Request**: header `Authorization`(필수), query `status`(선택): `pending`, `running`, `stopped`, `failed`, `deleting` 중 하나. 반복하면 마지막 값, 정의되지 않은 쿼리는 무시(`api-job-list`와 같다).
- **Response**: `200`, `WorkspaceListResponse { items: WorkspaceResponse[] }`. 없으면 빈 목록.
- **비즈니스 로직 단계**
  1. `WorkspaceRepository.list(유저 ID)`. 네임스페이스가 없으면 빈 목록이다(`Tenant` 확인은 하지 않는다).
  2. 각 CR의 `status`를 "상태 계산"대로 구하고, `status` 쿼리가 있으면 그 값만 남긴다.
  3. `created_at` 내림차순, 같으면 `name` 오름차순으로 정렬한다. 생성 시각이 초 단위라 같은 초가 흔하다(`domain-workspace-crd` 넘김 규칙).
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | `status`가 값 목록에 없음(빈 값, 대문자 포함) | `INVALID_PARAMETER` | 400 |
  | 공통 에러 | (공통) | 401 / 500 |

- **의존 리소스**: `CurrentUser`, `WorkspaceRepository`
- 읽기만 하므로 여러 번 불러도 상태가 바뀌지 않는다. 읽는 중의 생성·삭제·status 변경은 다음 폴링에 반영된다.

## API: workspace 상세
- **Method & Path**: `GET /api/v1/workspaces/{name}`
- **설명**: 자기 workspace 하나. 정리 중이면 없는 것과 같다.
- **Request**: header `Authorization`(필수), path `name`(제약 없음, "이름 규칙")
- **Response**: `200`, `WorkspaceResponse`. 정리 중이 아니므로 `status`는 `deleting`이 아니다. `api-workspace-access`부터는 `WorkspaceDetailResponse`(`token` 추가, `Cache-Control: no-store`)다(`docs/014-api-workspace-access/spec.md`).
- **비즈니스 로직 단계**
  1. 이름이 `WorkspaceName` 형식이 아니면 `WORKSPACE_NOT_FOUND`.
  2. `WorkspaceRepository.get(유저 ID, name)`. 없거나 정리 중이면 `WORKSPACE_NOT_FOUND`.
  3. `WorkspaceResponse`로 돌려준다(`api-workspace-access`부터는 토큰을 읽어 `WorkspaceDetailResponse`로).
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 없음, 정리 중, 잘못된 이름, 남의 것(유저 네임스페이스만 보므로 없음과 같다) | `WORKSPACE_NOT_FOUND` | 404 |
  | 공통 에러 | (공통) | 401 / 500 |

- **의존 리소스**: `CurrentUser`, `WorkspaceRepository`

## API: workspace 삭제
- **Method & Path**: `DELETE /api/v1/workspaces/{name}`
- **설명**: CR을 Foreground 전파로 지우고 본문 없이 `204`로 응답한다. 하위 리소스가 정리될 때까지 CR은 남고, 그동안 목록에 `deleting`으로 보인다.
- **Request**: header `Authorization`(필수), path `name`(제약 없음)
- **Response**: `204`, 본문 없음
- **비즈니스 로직 단계**
  1. 이름이 형식에 맞지 않으면 `WORKSPACE_NOT_FOUND`.
  2. `get`해서 없거나 정리 중이면 `WORKSPACE_NOT_FOUND`. 저장소는 정리 중인 CR도 지우기에 성공하므로 먼저 조회로 막는다(`domain-workspace-crd` 넘김 규칙).
  3. `WorkspaceRepository.delete(유저 ID, name)`. 조회 뒤에 사라졌으면(`WorkspaceNotFound`) `WORKSPACE_NOT_FOUND`.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 없음, 이미 정리 중, 잘못된 이름, 남의 것 | `WORKSPACE_NOT_FOUND` | 404 |
  | 공통 에러 | (공통) | 401 / 500 |

- **동시 요청**: 같은 workspace를 동시에 지우면 조회 시점에 따라 둘 다 204이거나 하나는 404다. 둘 다 204여도 결과(정리 중)는 같다.
- **의존 리소스**: `CurrentUser`, `WorkspaceRepository`

## 새·바뀐 `ErrorEnum`
| 식별자 | code | 상태 | 메시지 |
|---|---|---|---|
| `WORKSPACE_INVALID_NAME` | `workspace_invalid_name` | 400 | `WORKSPACE_NAME_RULE` |
| `WORKSPACE_LIMIT_EXCEEDED` | `workspace_limit_exceeded` | 400 | workspace 개수 한도를 넘었습니다. 방금 지운 workspace가 있다면 잠시 후 다시 시도해 주세요. |
| `WORKSPACE_NAME_DUPLICATED` | `workspace_name_duplicated` | 400 | 같은 이름의 workspace가 이미 있습니다. |
| `WORKSPACE_NAME_DELETING` | `workspace_name_deleting` | 400 | 같은 이름의 workspace를 정리하고 있습니다. 잠시 후 다시 시도해 주세요. |
| `WORKSPACE_NOT_FOUND` | `workspace_not_found` | 404 | workspace를 찾을 수 없습니다. |
| `TENANT_NOT_READY` | `tenant_not_ready` | 400 | 계정을 준비하고 있습니다. 잠시 후 다시 시도해 주세요. |

- `JOB_*` 네 항목(`JOB_LIMIT_EXCEEDED`, `JOB_NAME_DUPLICATED`, `JOB_INVALID_NAME`, `JOB_NOT_FOUND`)은 없앤다.
- `TENANT_NOT_READY`는 `Tenant`가 `Failed`(운영자가 고쳐야 함)일 때도 같다. 유저가 할 수 있는 일이 "기다리기"뿐이라 나누지 않는다. `Failed`는 operator 쪽에서 상태로 보인다.

## 저장소 변경
- `WorkspaceRepository.create`: 403 메시지 `being terminated`를 `NamespaceTerminating`으로 바꾼다. 지금은 500으로 올린다(`domain-workspace-crd` 에러 표). 네임스페이스는 손으로 지울 때만 종료 중이 되므로 클러스터 테스트로 재현한다(`component-operator-tenant` 실측 문구: `unable to create new content in namespace ... because it is being terminated`).

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 입력 검증, 401, 상태 계산, 정렬, 404 규칙, 저장소 예외 → 에러 코드 변환 | 단위(가짜 저장소, `TestClient`) |
| API 서비스 계정 권한으로 한 바퀴, 한도 11번째, 정리 중 이름, 목록의 `deleting`, 9개일 때 중복·정리 중 이름 뒤 10번째 성공(Quota 미사용), `Tenant` 준비 전 400과 `ensure` 뒤 성공 | 클러스터, 서비스 수준(`tests/k8s/`, k3d + 테스트 안에서 tenant operator 실행) |
| 네임스페이스 종료 중 생성 → `NamespaceTerminating` | 클러스터, 저장소 수준(operator 없음). 서비스에서는 `Tenant` 확인이 먼저 걸러 변환까지 가지 않을 수 있다 |
| 같은 이름 중복(409) | 저장소 변환은 기존 클러스터 테스트, 서비스 분기는 단위 |

- 정리 중 상태는 테스트가 CR에 자기 finalizer를 달아 만든다. workspace operator가 아직 없어 하위 리소스가 없으므로, 그냥 지우면 CR이 곧바로 사라진다.
- `status unknown for quota`는 재현이 비결정적이라 변환만 단위 테스트로 본다(`domain-workspace-crd`와 같다).

## job과 MongoDB 제거
- 없애는 것: job 라우터·서비스·저장소·모델·스키마, `render_job_manifests`, `k8s_names.py`의 job 이름 규칙(`JOB_NAME_MAX_LENGTH`, `JOB_NAME_RULE`, `is_job_name`, `validate_job_name`, `JobName`), `core/db/mongodb.py`, `app.state.db`, MongoDB 환경 변수, 의존 패키지 `pymongo`, `pyproject.toml`의 통합 테스트 마커 설명, job 테스트(단위·통합).
- 새 파일: 요청 모델·이름 경로 타입·`status` 쿼리 타입은 `schemas/workspace_request.py`, 응답과 응답 상태 타입은 `schemas/workspace_response.py`.
- 문서: `backend/CLAUDE.md` 고유 모듈(MongoDB·job 항목, `validation.py`의 `name` 코드, `k8s_names.py`의 "job 이름도 같은 규칙")과 "테스트 예외"(DB 제약으로 지키는 규칙은 PostgreSQL 통합 테스트, 클러스터가 지키는 규칙은 `tests/k8s/`), `README.md`, `docs/overview.md`의 MongoDB 언급.
- 옛 MongoDB `jobs` 데이터는 옮기지 않는다(PRD "범위 제외").

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `component-operator-workspace` | `status.phase`·`reason`을 쓰면 이 API가 그대로 보여 준다. 정리 중이면 phase와 상관없이 `deleting`이다 |
| `api-workspace-lifecycle` | 변경도 먼저 조회해 정리 중이면 404로 끝낸다(삭제와 같은 순서). 경로 이름 규칙(제약 없음, 형식이 틀리면 404)도 같다 |
| `domain-workspace-notebook`, 이후 `api-workspace` 수정 | 토큰은 상세 응답에만 더한다. URL은 비밀이 아니라 목록 항목(`WorkspaceResponse`)에도 싣는다(`api-workspace-access`에서 바꿨다) |
| `ui-workspace-list` | `deleting` 항목은 열기·삭제 버튼을 끄고 "삭제 중"으로 보여 준다(상세가 404). `workspace_limit_exceeded`, `workspace_name_deleting`, `tenant_not_ready`는 "잠시 후 다시" 안내다 |
| `ui-workspace-create` | `workspace_invalid_name`이면 이름 칸에 에러를 보여 준다 |

## 확인 필요
- 없음

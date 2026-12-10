# API: job 생성

로그인한 유저가 노트북 환경(job)을 만드는 API다. 생성 규칙(개수 제한, 이름 중복, 매니페스트 생성)은 `domain-job`의 `JobService.create_job`을 그대로 쓴다.

## API: job 생성
- **Method & Path**: `POST /api/v1/jobs`
- **설명**: job을 DB에만 기록하고 `pending`으로 바로 응답한다. 클러스터 반영은 operator가 한다.
- **Request**
  - header: `Authorization: Bearer <access_token>` (필수)
  - body (JSON)

    | 필드 | 타입 | 필수 | 기본값 | 규칙 |
    |---|---|---|---|---|
    | `name` | str | 예 | 없음 | DNS-1035 label, 1~30자(`JobName`). 대문자·공백을 바꿔 주지 않고 거절한다 |
    | `type` | str | 예 | 없음 | `notebook`만 허용 |
    | `size` | str | 아니요 | `small` | `small`, `medium`, `large` |

  - body의 정의되지 않은 필드(`owner_id` 등)는 무시한다(`api-auth` "요청 검증 에러"와 같은 규칙).
  - 여러 필드가 함께 틀리면 선언 순서(`name` → `type` → `size`)상 첫 필드의 코드 하나만 나간다. 콘솔이 직접 입력받는 `name`을 맨 앞에 둬, 이름 에러를 먼저 보여 준다.
- **Response**: `201`, `JobResponse`

  | 필드 | 타입 | 설명 |
  |---|---|---|
  | `id` | str | job ID(16진수 24자) |
  | `type` | str | `notebook` |
  | `name` | str | job 이름 |
  | `size` | str | 크기 프리셋 |
  | `desired_state` | str | 원하는 상태. 생성 시 `running` |
  | `status` | str | 관찰된 상태. 생성 시 `pending` |
  | `reason` | str 또는 null | 실패 사유. 생성 시 null |
  | `created_at`, `updated_at` | datetime | UTC, 밀리초(`ResponseDatetime`) |

  - 매니페스트(`resources`), `slot`, `namespace`, `owner_id`, 삭제 필드는 담지 않는다. 내부 값이고, 소유자는 요청한 유저 자신이기 때문이다.
  - 요청과 같이 평평한 모양이다(`template.size` → `size`). 목록·상세도 이 모양을 기본으로 쓴다.
- **비즈니스 로직 단계**
  1. 현재 유저 의존성으로 유저를 받는다. 실패하면 401이고 job을 만들지 않는다.
  2. `JobService.create_job(owner_id=<현재 유저 ID>, name, template={size})`를 호출한다.
     - 빈 슬롯이 없으면 `JOB_LIMIT_EXCEEDED`, 같은 이름이 있으면 `JOB_NAME_DUPLICATED`(`domain-job` 그대로).
  3. 만든 job을 `JobResponse`로 돌려준다.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
  | `name` 누락·빈 값·31자 이상·대문자·숫자로 시작·`-`로 끝남·공백 | `JOB_INVALID_NAME` | 400 |
  | `type` 누락·`notebook`이 아님(`web` 포함) | `INVALID_PARAMETER` | 400 |
  | `size`가 프리셋이 아님 | `INVALID_PARAMETER` | 400 |
  | body 없음, JSON 깨짐, JSON 객체가 아님, `Content-Type: application/json`이 아님 | `INVALID_PARAMETER` | 400 |
  | 삭제되지 않은 job이 이미 10개 | `JOB_LIMIT_EXCEEDED` | 400 |
  | 삭제되지 않은 자기 job에 같은 이름이 있음 | `JOB_NAME_DUPLICATED` | 400 |
  | DB 실패 | `unknown_error` | 500 |

- **의존 리소스**: 현재 유저 의존성(`CurrentUser`), `JobService`(MongoDB `jobs`, `Clock`)

## 새 `ErrorEnum`
| 식별자 | code | 상태 | 메시지 |
|---|---|---|---|
| `JOB_INVALID_NAME` | `job_invalid_name` | 400 | job 이름은 1~30자이고, 영소문자로 시작해 영소문자나 숫자로 끝나야 하며, 영소문자·숫자·`-`만 쓸 수 있습니다. |

- 요청 검증 에러 표(`api-auth` spec "요청 검증 에러")에 `name` → `JOB_INVALID_NAME`을 더한다. 콘솔이 직접 입력받는 값은 이름뿐이라 이름만 따로 구분한다. 크기·타입은 선택지라 일반 코드로 둔다.
- 이 표는 엔드포인트와 상관없이 필드 이름으로 적용된다. 이후 다른 리소스의 `name` 필드도 이 코드를 받는다. job 외의 리소스에 이름 필드가 생기면 표를 다시 본다.

## 검사 순서
- FastAPI는 body의 JSON을 먼저 읽고, 그다음 의존성(현재 유저)과 필드 검증을 처리한다. 그래서 토큰이 없어도 JSON이 깨졌으면 400이고, JSON이 맞으면 필드가 틀려도 401이 먼저다.
- "토큰이 없으면 401" 테스트는 올바른 body를 보낸다. 어느 쪽이든 job은 만들어지지 않는다.

## 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 유저가 빈 슬롯보다 많이 동시에 생성 | 빈 슬롯 수만큼만 201, 나머지는 `JOB_LIMIT_EXCEEDED`(`domain-job` 그대로) |
| 같은 이름으로 동시에 생성 | 하나만 201, 나머지는 `JOB_NAME_DUPLICATED`(마지막 빈 슬롯을 두고 겹치면 `JOB_LIMIT_EXCEEDED`일 수 있다) |
| 다른 유저가 같은 이름으로 생성 | 둘 다 201. 이름 중복은 유저 단위다 |
| 응답을 못 받은 클라이언트가 같은 요청을 재시도 | 첫 요청이 저장됐으면 `JOB_NAME_DUPLICATED`. 멱등 키는 범위 밖(PRD) |

## 상태
- 생성 직후 `desired_state=running`, `status=pending`이다. operator가 없거나 멈춰 있으면 `pending`에 머문다. 이 API는 클러스터 반영을 보장하지 않는다(`CLAUDE.md` "operator 패턴").

## 의존 리소스
- MongoDB `jobs`(`domain-job`). 새 컬렉션·인덱스·필드가 없다.
- 문서 갱신: README API 표.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-job-list`, `api-job-get` | 응답은 `JobResponse`를 기본으로 쓴다. 상세는 접속 정보 필드를 더한다(`domain-job-notebook`) |
| `web` 타입을 추가할 때 | 요청 모델을 `type`으로 구별하는 유니언으로 바꾼다. 그러면 검증 에러 위치(`loc`)에 타입 이름이 끼어(`("body", "notebook", "name")`) 필드별 코드 매핑이 깨지므로 매핑도 함께 고친다 |
| `ui-job-create` | 이름은 영소문자로 시작하는 1~30자이고, 크기를 고르지 않으면 `small`이다. `job_invalid_name`이면 이름 입력 칸에 에러를 보여 준다 |

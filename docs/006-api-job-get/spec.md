# API: job 상세

로그인한 유저가 자기 job 하나를 보는 API다. 응답은 `api-job-create`의 `JobResponse`를 그대로 쓰고, 찾는 조건은 `api-job-list`와 같다.

## API: job 상세
- **Method & Path**: `GET /api/v1/jobs/{job_id}`
- **설명**: 삭제되지 않은 자기 job 하나를 돌려준다. 찾지 못하면 이유와 상관없이 같은 404다.
- **Request**
  - header: `Authorization: Bearer <access_token>` (필수)
  - path

    | 이름 | 타입 | 필수 | 규칙 |
    |---|---|---|---|
    | `job_id` | str | 예 | 형식 검증으로 400을 내지 않는다. 형식이 틀려도 404다("job ID 형식") |

  - 쿼리 파라미터는 없다. 보내도 무시한다.
- **Response**: `200`, `JobResponse`(`docs/004-api-job-create/spec.md` "Response"와 같다)
  - 상세 전용 필드는 없다. 접속 URL·노트북 토큰은 `domain-job-notebook` 뒤 이 기능을 수정해 더한다(PRD).
- **비즈니스 로직 단계**
  1. 현재 유저 의존성으로 유저를 받는다. 실패하면 401이다.
  2. `_id`가 `job_id`이고 `owner_id`가 현재 유저이며 삭제되지 않은 job을 저장소에서 읽는다. 저장소는 `job_id`가 job ID 형식이 아니면 DB를 읽지 않고 없음으로 돌려준다(서비스는 형식을 따로 보지 않는다).
  3. 없으면 `JOB_NOT_FOUND`.
  4. job을 `JobResponse`로 바꿔 돌려준다.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
  | 없는 ID, 다른 유저의 job, 삭제된 job | `JOB_NOT_FOUND` | 404 |
  | 라우트에 닿은 형식이 틀린 ID(길이·문자, 대문자 16진수 포함) | `JOB_NOT_FOUND` | 404 |
  | DB 실패 | `unknown_error` | 500 |

- **의존 리소스**: 현재 유저 의존성(`CurrentUser`), `JobService`(MongoDB `jobs`)

## job ID 형식
- job ID는 소문자 16진수 24자 하나뿐이다. 응답의 `id`가 이 모양이다(`JobResponse.id`).
- `ObjectId.is_valid`는 대문자 16진수도 받아 같은 job으로 바꾼다(직접 확인). 그대로 쓰면 한 job에 URL이 여러 개 생긴다. 그래서 소문자 24자만 ID로 보고, 나머지는 없는 ID와 같은 404로 둔다.
- 검사는 `re.fullmatch(r"[0-9a-f]{24}", job_id)`로 한다. `re.match(r"^...$")`는 끝의 `\n`(경로 `%0A`)을 통과시킨다(리뷰에서 확인).
- 형식 검사는 저장소의 한 함수에서만 한다. `soft_delete`도 같은 함수를 쓰게 바꿔, 상세와 삭제가 같은 ID를 같은 job으로 본다(`domain-job` 동작 변경: 대문자 ID는 이제 삭제 대상이 아니다. 아직 이 함수를 부르는 API가 없어 영향받는 클라이언트가 없다).
- 형식 에러를 400이 아니라 404로 두는 근거는 `CLAUDE.md` "에러 상태 코드"(잘못된 ID도 같은 404)다.

## 검사 순서
- 현재 유저 의존성이 먼저다. 토큰이 없으면 `job_id`가 무엇이든 401이다.
- 아래는 라우트에 닿지 않아 프레임워크가 처리한다. 이 API의 동작이 아니므로 따로 막지 않는다(`CLAUDE.md` "프레임워크가 직접 내는 4xx는 그대로").

  | 요청 | 결과(직접 확인) |
  |---|---|
  | `GET /api/v1/jobs/`(빈 ID) | 307, `/api/v1/jobs`(목록)로 리다이렉트 |
  | `GET /api/v1/jobs/{id}/`(끝에 `/`) | 307, `/api/v1/jobs/{id}`로 리다이렉트 |
  | `/`가 든 ID(`%2F` 포함) | 토큰과 상관없이 프레임워크 404(`{"detail": "Not Found"}`, `code` 없음) |

## 동시 요청
| 상황 | 결과 |
|---|---|
| 읽는 중에 같은 유저가 그 job을 삭제 | 삭제 전이면 200, 후면 404. 다음 요청(폴링)에 반영된다 |
| operator가 읽는 중에 `status`를 바꿈 | 바뀌기 전이나 후 중 하나로 보인다 |

- 읽기만 하므로 상태를 바꾸지 않는다. 같은 요청을 여러 번 보내도 결과에 영향이 없다.

## 상태
- 모든 상태(`pending`·`running`·`stopped`·`failed`)의 job을 돌려준다. `failed`면 `reason`에 사유가 있다.
- 삭제 요청 후 operator가 아직 정리 중인 job도 이미 삭제됐으므로 404다(`api-job-list` "상태"와 같다).

## 의존 리소스
- MongoDB `jobs`(`domain-job`). 새 컬렉션·필드·인덱스가 없다. 조건에 `_id`가 있어 기본 `_id` 인덱스로 한 문서만 읽는다.
- 문서 갱신: README API 표, `backend/CLAUDE.md` 고유 모듈(`error_response.py`에 `ERROR_404`, `job_repository.py`에 "job ID 형식 검사도 여기서만").
- 테스트 갱신: `soft_delete`의 대문자 ID 케이스를 저장소 통합 테스트에 더한다(`domain-job` 동작 변경을 테스트로 남긴다).

## 새 `ErrorEnum`
없다. `JOB_NOT_FOUND`(`job_not_found`, 404)를 다시 쓴다(`domain-job`).
- 404를 내는 첫 API라 OpenAPI 에러 문서 `ERROR_404`(대표 example `job_not_found`)를 `schemas/error_response.py`에 더하고, 이 엔드포인트에만 붙인다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-job-delete` | 같은 조건(소유자, 삭제 안 됨)과 같은 ID 형식 검사(저장소 함수)를 쓴다. 상세가 404인 job은 삭제도 404다 |
| `domain-job-notebook` 뒤 `api-job-get` 수정 | 접속 URL·노트북 토큰은 이 응답에만 더한다. 목록·생성 응답에는 싣지 않는다(토큰을 job마다 실어 보내지 않는다) |
| `ui-job-create` | 만든 뒤 응답의 `id`로 이 API를 폴링해 `running`·`failed`를 기다린다. 404면 그 사이 삭제된 것이다 |

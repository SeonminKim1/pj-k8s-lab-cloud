# API: job 삭제

로그인한 유저가 자기 job 하나를 soft delete하는 API다. 삭제 규칙은 `domain-job`의 `delete_job`을 그대로 쓰고, 찾는 조건과 ID 형식은 `api-job-get`과 같다.

## API: job 삭제
- **Method & Path**: `DELETE /api/v1/jobs/{job_id}`
- **설명**: 삭제되지 않은 자기 job 하나를 soft delete하고 바로 응답한다. 찾지 못하면 이유와 상관없이 같은 404다.
- **Request**
  - header: `Authorization: Bearer <access_token>` (필수)
  - path

    | 이름 | 타입 | 필수 | 규칙 |
    |---|---|---|---|
    | `job_id` | str | 예 | 상세와 같은 `JobIdPath`. 형식 검증으로 400을 내지 않는다. 형식이 틀려도 404다(`api-job-get` "job ID 형식") |

  - 쿼리 파라미터와 본문은 없다. 보내도 무시한다.
- **Response**: `204`, 본문 없음. `Content-Type` 헤더도 없다(JSON이 아니다)
  - 지운 job은 이후 목록·상세에 없으므로 돌려줄 값이 없다. 콘솔은 성공 여부만 보고 목록을 다시 읽는다.
- **비즈니스 로직 단계**
  1. 현재 유저 의존성으로 유저를 받는다. 실패하면 401이다.
  2. `_id`가 `job_id`이고 `owner_id`가 현재 유저이며 삭제되지 않은 job 하나를, 한 번의 조건부 갱신으로 `is_deleted=true`, `deleted_at=now`, `updated_at=now`로 바꾼다. `now`는 주입한 시계의 시각이다. 저장소는 `job_id`가 job ID 형식이 아니면 DB에 쓰지 않고 실패로 돌려준다.
  3. 바뀐 문서가 없으면 `JOB_NOT_FOUND`.
  4. 본문 없이 204로 응답한다.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
  | 없는 ID, 다른 유저의 job, 이미 삭제된 job | `JOB_NOT_FOUND` | 404 |
  | 라우트에 닿은 형식이 틀린 ID(길이·문자, 대문자 16진수 포함) | `JOB_NOT_FOUND` | 404 |
  | DB 실패 | `unknown_error` | 500 |

- **의존 리소스**: 현재 유저 의존성(`CurrentUser`), `JobService`(MongoDB `jobs`)

## 바꾸는 필드
| 필드 | 값 |
|---|---|
| `is_deleted` | `true` |
| `deleted_at`, `updated_at` | 요청 시각(UTC, 밀리초) |

- `desired_state`·`status`·`reason`·`resources`는 그대로 둔다. operator는 `is_deleted`만 보고 정리한다(`component-operator-cleanup`). 삭제된 job은 응답으로 다시 나가지 않으므로 상태를 맞출 필요가 없다.
- `slot`·`name`도 그대로 둔다. 부분 유니크 인덱스(`is_deleted: false`만 대상)에서 빠지므로 바로 다시 쓸 수 있다.

## 검사 순서
- 현재 유저 의존성이 먼저다. 토큰이 없으면 `job_id`가 무엇이든 401이다.
- 아래는 라우트에 닿지 않아 프레임워크가 처리한다(`CLAUDE.md` "프레임워크가 직접 내는 4xx는 그대로").

  | 요청 | 결과(직접 확인) |
  |---|---|
  | `DELETE /api/v1/jobs/`(빈 ID) | 307, `/api/v1/jobs`로 리다이렉트. 따라가면 405(목록 경로에 DELETE가 없다) |
  | `DELETE /api/v1/jobs`(ID 없음) | 405 |
  | `DELETE /api/v1/jobs/{id}/`(끝에 `/`) | 307, `/api/v1/jobs/{id}`로 리다이렉트 |
  | `/`가 든 ID(`%2F` 포함) | 토큰과 상관없이 프레임워크 404(`{"detail": "Not Found"}`, `code` 없음) |

## 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 job을 동시에 삭제(더블 클릭 등) | 조건부 갱신이라 하나만 204, 나머지는 404(`domain-job` "동시 요청") |
| 삭제와 생성이 겹침(한도 10개에서 하나를 지우며 새로 만들거나, 지우는 job과 같은 이름으로 만듦) | 삭제가 반영되기 전이면 400(`JOB_LIMIT_EXCEEDED` 또는 `JOB_NAME_DUPLICATED`)일 수 있다. 다시 요청하면 성공한다(`domain-job` "동시 요청") |
| DB에는 반영됐는데 응답 전에 실패(500) | 다시 보내면 404다. 이때 404는 이미 지워졌다는 뜻이다 |
| 삭제와 상세·목록이 겹침 | 삭제 전이면 보이고, 후면 없다 |
| operator가 삭제 중인 job의 `status`를 바꿈 | 서로 다른 필드라 삭제는 그대로 성공한다 |

## 상태
- 모든 상태(`pending`·`running`·`stopped`·`failed`)의 job을 지울 수 있다(PRD).
- 응답 뒤에도 클러스터 리소스는 operator가 지울 때까지 남는다. 그 사이 같은 이름으로 만든 새 job은 `pending`에 머문다(`CLAUDE.md` "멀티테넌시·제한").

## 의존 리소스
- MongoDB `jobs`(`domain-job`). 새 컬렉션·필드·인덱스가 없다. 조건에 `_id`가 있어 기본 인덱스로 한 문서만 갱신한다.
- 문서 갱신: README API 표, `backend/CLAUDE.md` 고유 모듈(`error_response.py`의 "404는 상세에만" 문구), `job_router.py`의 400·404 부착 주석.

## 새 `ErrorEnum`
없다. `JOB_NOT_FOUND`(`job_not_found`, 404)를 다시 쓴다. OpenAPI 에러 문서는 상세와 같은 `ERROR_404`를 이 엔드포인트에도 붙인다. 입력 검증이 없어 400은 붙이지 않는다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `component-operator-cleanup` | `is_deleted=true`인 job의 리소스를 지운다. `desired_state`·`status`는 삭제 판단에 쓰지 않는다 |
| `component-operator-reconcile` | `status`·`reason`을 쓸 때 문서를 통째로 바꾸지 않고 그 필드만 갱신한다. 통째로 바꾸면 사이에 들어온 `is_deleted=true`를 덮어쓴다 |
| `component-metering` | 삭제 시 구간을 닫는 시각(`deleted_at`인지 실제 삭제 시각인지)을 정한다(PRD "확인 필요") |
| `ui-job-list` | 지우기 전에 확인을 받는다(되돌릴 수 없다). 204는 본문이 없으므로 JSON으로 파싱하지 않는다. 204면 목록을 다시 읽고, 404면 이미 없는 것으로 보고 목록을 다시 읽는다 |

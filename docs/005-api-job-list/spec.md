# API: job 목록

로그인한 유저가 자기 job 목록을 보는 API다. 항목 모양은 `api-job-create`의 `JobResponse`를 그대로 쓴다.

## API: job 목록
- **Method & Path**: `GET /api/v1/jobs`
- **설명**: 삭제되지 않은 자기 job을 모두 최신순으로 돌려준다. 페이지를 나누지 않는다(유저당 최대 10개, PRD "규칙").
- **Request**
  - header: `Authorization: Bearer <access_token>` (필수)
  - query

    | 이름 | 타입 | 필수 | 기본값 | 규칙 |
    |---|---|---|---|---|
    | `status` | str | 아니요 | 없음(전체) | `pending`, `running`, `stopped`, `failed` 중 하나 |

  - `status`를 두 번 이상 지정하면 마지막 값만 쓴다(FastAPI 기본 동작). 여러 상태를 함께 거르는 기능은 없고, 콘솔은 반복해 보내지 않으므로 따로 막지 않는다.
  - 정의되지 않은 쿼리 파라미터는 무시한다(body의 정의되지 않은 필드를 무시하는 것과 같다).
- **Response**: `200`, `JobListResponse`

  | 필드 | 타입 | 설명 |
  |---|---|---|
  | `items` | `JobResponse` 목록 | 자기 job. 최신순. 없으면 빈 목록 |

  - `JobResponse`는 `docs/004-api-job-create/spec.md` "Response"와 같다.
  - 목록을 객체로 감싸는 이유: 나중에 페이지네이션이 필요해지면 `next_cursor` 같은 필드를 더하기만 하면 된다(PRD "규칙").
- **비즈니스 로직 단계**
  1. 현재 유저 의존성으로 유저를 받는다. 실패하면 401이다.
  2. `owner_id`가 현재 유저이고 삭제되지 않은 job을 읽는다. `status`가 있으면 그 상태만 읽는다.
  3. `created_at` 내림차순, 같으면 `id` 내림차순으로 정렬한다.
  4. 각 job을 `JobResponse`로 바꿔 `items`에 담아 돌려준다.
- **에러 케이스**

  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
  | `status`가 상태 값이 아님(빈 값, 대문자 `RUNNING` 포함) | `INVALID_PARAMETER` | 400 |
  | DB 실패 | `unknown_error` | 500 |

- **의존 리소스**: 현재 유저 의존성(`CurrentUser`), `JobService`(MongoDB `jobs`)

## 순서
- 같은 밀리초에 만든 job도 `id`로 갈라 요청마다 순서가 같다.
- ObjectId도 만든 시각을 담지만 초 단위라 1차 기준으로는 거칠다. 그래서 1차 기준은 `created_at`이고, ID는 동점을 가르는 데만 쓴다.

## 검사 순서
- 현재 유저 의존성이 쿼리 검증보다 먼저 실패한다. 토큰이 없으면 `status`가 틀려도 401이다(`api-job-create` "검사 순서"와 같은 결과).

## 동시 요청
| 상황 | 결과 |
|---|---|
| 목록을 읽는 중에 같은 유저가 job을 만들거나 삭제 | 읽기 시점에 따라 들어갈 수도 빠질 수도 있다. 다음 요청(폴링)에 반영된다 |
| operator가 읽는 중에 `status`를 바꿈 | 바뀌기 전이나 후 중 하나로 보인다 |

- 읽기만 하므로 상태를 바꾸지 않는다. 같은 요청을 여러 번 보내도 결과에 영향이 없다.

## 상태
- 모든 상태(`pending`·`running`·`stopped`·`failed`)의 job이 나온다. 삭제된 job만 빠진다.
- 삭제 요청 후 operator가 아직 리소스를 정리하는 중인 job도 이미 삭제됐으므로 나오지 않는다.

## 의존 리소스
- MongoDB `jobs`(`domain-job`). 새 컬렉션·필드가 없다.
- 새 인덱스도 만들지 않는다. 조건(`owner_id`, 삭제 안 됨)은 기존 부분 인덱스 `uniq_owner_slot`(`owner_id`, `slot`, 삭제 안 된 것만)이 받고, 결과가 최대 10개라 메모리 정렬로 충분하다. PLAN에서 확인한다.
- 문서 갱신: README API 표.

## 새 `ErrorEnum`
없다. 쿼리 검증 에러는 요청 검증 에러 표(`api-auth` spec)에서 body 필드가 아니므로 `INVALID_PARAMETER`가 된다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `ui-job-list` | 응답의 `items`를 쓴다. 페이지가 없으므로 한 번 요청으로 전체를 받는다. 상태 폴링도 이 API를 다시 부른다 |
| `api-job-get` | 목록과 같은 조건(소유자, 삭제 안 됨)으로 찾는다. 목록에 없는 job은 상세도 404다 |
| 목록이 한도 없이 커지는 기능(삭제 이력 등) | `JobListResponse`에 다음 페이지 필드를 더한다. 순서 기준(`created_at`, 같으면 `id`)을 cursor로 쓴다 |

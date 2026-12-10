# Domain: user

## 설명
user는 콘솔에 가입한 사람 한 명이다.
- `api-auth`가 이 도메인의 가입·자격 증명 확인·조회 로직을 호출한다.
- 유저 ID는 job의 `owner_id`와 네임스페이스 `user-{유저 ID}`에 쓰인다.

## 모델

### user 문서 (MongoDB `users`)
| 필드 | 타입 | 설명 | 정하는 쪽 |
|---|---|---|---|
| `_id` | str | 유저 ID. `u` + 소문자 16진수 12자(13자). 유저 ID 형식 규칙(`models/k8s_names.py`)을 만족한다. 바꿀 수 없다 | 서버 |
| `email` | str | 정규화한 이메일(아래 "이메일 정규화"). 최대 254자 | 유저 |
| `password_hash` | str | argon2id 해시(PHC 문자열). 원문은 저장하지 않는다 | 서버 |
| `created_at` | datetime | UTC, 밀리초 | 서버 |

- 유저 ID를 `_id`에 둔다. 따로 유니크 인덱스를 두지 않아도 겹치지 않고, 조회 키도 하나로 끝난다.
- 모델 안에서는 `id` 필드로 다루고, `_id` 변환은 저장소에서만 한다(`jobs`와 같은 방식).
- `User` 모델의 `password_hash`는 repr에서 빼고(`Field(repr=False)`), 검증 에러에도 입력값을 싣지 않는다(`hide_input_in_errors=True`). 예외 메시지나 로그에 모델이나 깨진 문서가 찍혀도 해시가 나오지 않게 하기 위해서다.

### 인덱스
| 키 | 조건 | 지키는 규칙 |
|---|---|---|
| `_id` (기본) | — | 유저 ID 유일 |
| `email` 유니크 (`uniq_email`) | 없음 | 이메일 중복 금지(대소문자 무시는 정규화로 지킨다) |

### 이메일 정규화
- 가입 이메일은 `email_validator.validate_email`을 직접 호출해 검증한다(`check_deliverability=False`, `allow_smtputf8=False`, `strict=True`). `strict=True`는 로컬 부분 64자 제한을 위해 둔다.
  - Pydantic `EmailStr`은 쓰지 않는다. `"이름 <a@b.com>"` 같은 표시 이름 형식까지 받아 주기 때문이다.
  - ASCII 주소만 받는다. 유니코드 로컬 부분은 소문자화 결과가 일정하지 않고, IDN 도메인은 유니코드와 punycode 표기가 서로 다른 문자열이 되어 중복 검사를 피해 갈 수 있다.
  - `allow_smtputf8=False`는 로컬 부분만 막는다. 그래서 입력과 `normalized`가 모두 ASCII인지 따로 확인한다. punycode 도메인(`xn--`)도 `normalized`가 유니코드로 바뀌므로 거절된다.
  - `test`, `localhost` 같은 특수 용도 도메인은 거절된다. 테스트와 example은 `example.com`을 쓴다.
- 앞뒤 공백은 검증 전에 지운다. 콘솔을 거치지 않고 API를 바로 호출해도 같은 값이 되게 하기 위해서다. 입력 화면(`ui-login`)도 따로 정리한다.
- 저장 값은 검증 결과의 `normalized`를 전체 소문자로 바꾼 것이다.
- 공백 제거와 소문자화는 `normalize_email` 함수 하나에서만 한다. 가입과 로그인이 함께 쓴다.

### 입력 형식 (`models/user_models.py`)
| 타입 | 쓰는 곳 | 규칙 |
|---|---|---|
| `Email` | 가입 | 위 "이메일 정규화"의 검증을 거친 뒤 정규화한 값 |
| `Password` | 가입 | 8~128자(문자 수 기준). 문자 종류는 제한하지 않지만, UTF-8로 인코딩할 수 없는 문자(짝 없는 서로게이트)는 거절한다 |
| 로그인 이메일·비밀번호 | 로그인 | 1~254자, 1~128자 문자열. UTF-8로 인코딩할 수 없는 문자는 거절한다(해시·DB 조회에서 500이 나지 않게). 그 밖의 형식 규칙은 적용하지 않는다(규칙이 엄격해져도 기존 유저가 로그인할 수 있게). 이메일은 서비스가 `normalize_email`로 정규화한다 |

## 상태
없음.

## 비즈니스 규칙
- 유저 ID는 서버가 랜덤으로 만들고 바꿀 수 없다(`CLAUDE.md` "유저 ID").
- 이메일은 대소문자를 무시하고 유일하다. 동시에 가입해도 하나만 성공한다.
- 비밀번호 길이와 저장·노출 규칙은 `CLAUDE.md` "비밀번호"를 따른다. 길이 규칙은 가입할 때만 적용한다.
- 로그인에서 없는 이메일과 틀린 비밀번호는 같은 에러로 거절하고, 걸리는 시간도 비슷하게 맞춘다.
- 가입에서는 이미 쓰인 이메일을 중복이라고 알린다. 이메일 인증이 없어 숨겨도 유저만 헷갈리기 때문이다(가입 여부 노출은 감수).

## 비즈니스 로직

### 비밀번호 해시 — `services/password_hashing.py` (순수 함수)
- **`hash_password(password) → str`**: argon2id 해시(`argon2-cffi` 기본 파라미터).
- **`verify_password(password_hash, password) → bool`**: 맞으면 True. 틀리거나 해시 형식이 깨졌으면 False.
- **`verify_dummy(password) → None`**: 더미 해시로 검증만 한다. 이메일이 없을 때 시간을 맞추는 용도다.
  - 더미 해시는 모듈을 불러올 때 같은 `PasswordHasher`로 한 번 만든다. 파라미터가 바뀌어도 걸리는 시간이 같게 유지된다.
- 해시 파라미터가 바뀌었을 때 기존 해시를 다시 만드는 일(`check_needs_rehash`)은 하지 않는다.

### 해시 실행 방식
- argon2 한 번에 수십 ms가 걸리고 메모리를 64MiB 쓴다. 이벤트 루프에서 바로 부르면 그동안 API 전체가 멈춘다.
- 그래서 `UserService`는 해시·검증을 해시 전용 스레드 풀에서 돌린다. argon2-cffi는 계산 중 GIL을 풀어서 스레드로 실제 병렬 처리된다.
- 풀의 스레드 수가 동시에 도는 해시·검증 수의 상한이다(환경 변수 `PASSWORD_HASH_CONCURRENCY`, 기본 4). 넘치는 요청은 풀의 큐에서 기다린다. 메모리 사용량을 묶고, 다른 동기 작업이 쓰는 기본 스레드 풀과 섞이지 않게 하기 위해서다.

### 가입 — `UserService.register(email, password) → User`
1. 비밀번호를 해시한다.
2. 저장소가 만든 새 유저 ID로 insert한다.
   - 이메일이 충돌하면 `USER_EMAIL_DUPLICATED`.
   - 유저 ID가 충돌하면 새 ID로 다시 시도한다. 3번 모두 충돌하면 내부 예외(500).
3. 만든 유저를 돌려준다.

### 자격 증명 확인 — `UserService.authenticate(email, password) → User`
1. 이메일을 `normalize_email`로 정규화해 유저를 찾는다.
2. 없으면 `verify_dummy`를 실행한 뒤 `USER_INVALID_CREDENTIALS`.
3. 비밀번호가 틀리면 `USER_INVALID_CREDENTIALS`.
4. 맞으면 유저를 돌려준다.

### 조회 — `UserService.find_user(user_id) → User | None`
- 유저 ID로 찾는다. 없으면 None. 없을 때 어떤 에러로 응답할지는 호출하는 쪽(`api-auth`)이 정한다.

### 저장소 — `repository/user_repository.py`
- `new_id()`가 `u` + `secrets.token_hex(6)`을 만든다. ID 생성은 저장소에서만 한다(`jobs`와 같은 방식).
- insert의 `DuplicateKeyError`는 충돌한 키가 `_id`인지 `email`인지 보고 내부 예외로 바꾼다. 서비스는 이 내부 예외만 다룬다.

## 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 가입: 이미 쓰인 이메일(대소문자만 다른 것 포함) | `USER_EMAIL_DUPLICATED` | 400 |
| 로그인: 없는 이메일, 틀린 비밀번호 | `USER_INVALID_CREDENTIALS` | 401 |
| 이메일·비밀번호 형식 오류(빈 값, 길이 초과, 형식 틀림, 표시 이름 포함, 비ASCII, 짝 없는 서로게이트) | 입력 모델 검증 에러 | 422 → 400 변환(`api-auth`)이 처리 |
| 유저 ID 3번 연속 충돌 | 내부 예외 | 500 (전역 핸들러) |
| 저장된 해시가 깨짐 | — | `verify_password`가 False → `USER_INVALID_CREDENTIALS` |
| DB 실패·타임아웃 | — | 500 (전역 핸들러) |

### 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 이메일로 동시에 가입(대소문자만 다른 것 포함) | 하나만 성공, 나머지는 `USER_EMAIL_DUPLICATED` |
| 두 가입이 같은 유저 ID를 뽑음 | 늦은 쪽이 새 ID로 다시 시도해 둘 다 성공 |
| 가입·로그인이 한꺼번에 몰림 | 해시·검증은 동시에 `PASSWORD_HASH_CONCURRENCY`개까지만 돌고 나머지는 기다린다. API의 다른 요청은 막히지 않는다 |

## 의존 리소스
- MongoDB `users` 컬렉션.
- `core/dependencies.py`가 DB → `UserRepository` → `UserService` 순서로 조립한다. 시각은 `Clock`으로, 해시 스레드 풀은 생성자로 주입한다.
- lifespan: 시작할 때 `users` 인덱스와 해시 스레드 풀을 만들고, 종료할 때 풀을 닫는다.
- 새 의존 패키지: `argon2-cffi`(해시), `email-validator`(이메일 형식).
- 문서 갱신: `docs/overview.md` 5장 `users` 표를 `_id`(유저 ID)·`email` 유니크로 고친다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-auth` | 가입 요청은 `Email`·`Password`로, 로그인 요청은 위 "로그인 이메일·비밀번호" 규칙으로 검증한다. 길이 상한은 요청 크기를 묶기 위한 것이다 |
| `api-auth` | 첫 API 기능으로서 422 → 400 변환과 이메일·비밀번호 형식 오류용 `ErrorEnum`을 만든다. 검증 에러의 응답 본문과 로그에 입력값을 싣지 않는다(Pydantic 에러에는 비밀번호 원문이 `input`으로 들어 있다) |
| `api-auth` | 응답·JWT에 `password_hash`를 넣지 않는다. JWT subject는 유저 ID이고, `find_user`가 None이면 401로 응답한다 |
| `api-job-*` | `owner_id`는 JWT의 유저 ID만 쓴다 |

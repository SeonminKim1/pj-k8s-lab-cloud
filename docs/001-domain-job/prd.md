# PRD: domain-job

## 배경과 목적
job API(`api-job-*`)와 operator는 모두 같은 job 모델과 규칙을 쓴다. 개수 제한, 이름 중복, 매니페스트 생성을 이 기능에서 한 곳에 만들어 두면, 이후 기능은 규칙을 다시 구현하지 않고 호출만 하면 된다.

## 대상
이후 기능을 만드는 쪽(`api-job-*`, `component-operator-*`)이 쓴다. 유저에게 직접 보이는 것은 없다.

## 하는 일

### 1. job 모델
- `jobs` 컬렉션에 저장할 job 문서 모델을 만든다.
- 유저 입력은 `notebook` 타입 템플릿 하나다. 입력값은 이름과 크기 프리셋이다.
- 상태(`desired_state`, `status`)는 값만 정의한다. 전이 규칙은 operator 기능에서 만든다.

### 2. 매니페스트 생성
- 템플릿 입력으로 JupyterLab 매니페스트(PVC, Deployment, Service)를 만든다.
- 라벨, 네임스페이스, 리소스 크기, 보안 설정, readinessProbe는 서버가 고정한다.
- 이름·유저 ID·이미지 참조의 형식 규칙은 한 모듈에만 둔다.

### 3. job 생성과 삭제
- 생성할 때 개수 제한과 이름 중복을 검사한다.
- 삭제는 soft delete다. 삭제하면 그 job의 슬롯과 이름을 다시 쓸 수 있다.

### 4. 기반 구조
- `core/dependencies.py`에서 DB, 저장소, 서비스를 조립한다.
- 앱 시작(lifespan) 시 DB에 연결하고 인덱스를 만든다.

## 규칙
`CLAUDE.md`의 "멀티테넌시·제한", "핵심 도메인 — job", "시각"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **개수 제한**은 슬롯 번호 유니크 인덱스로 지킨다. 동시 요청에서도 10개를 넘지 않는다.
- **이름 중복**은 삭제되지 않은 job만 대상으로 하는 부분 유니크 인덱스로 막는다.
- **새 job의 상태**는 `desired_state=running`, `status=pending`이다.
- **소유자(`owner_id`)**는 유저 ID 형식만 검증한 문자열로 받는다. 유저가 실제로 있는지는 `domain-user`와 `api-auth` 이후에 확인한다.

## 완료 기준
**서비스 테스트**로 다음을 확인한다.
- notebook 입력으로 만든 매니페스트에 보안 기본값, 라벨, readinessProbe가 들어 있다.
- 11번째 job과 중복된 이름은 거절된다.
- 삭제한 job의 이름과 슬롯을 다시 쓸 수 있다.

**통합 테스트**(실제 MongoDB)로 다음을 확인한다.
- 같은 유저가 동시에 여러 개를 만들어도 10개를 넘지 않는다.
- 같은 이름으로 동시에 만들면 하나만 성공한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| HTTP 라우터 | `api-job-*` |
| 단건 조회 | `api-job-get` |
| 목록 | `api-job-list` |
| 중지·시작 | `api-job-lifecycle` |
| 상태 전이 규칙 | `component-operator-reconcile` |
| 옛 리소스 정리 전 apply 보류 | `component-operator-cleanup` |
| 접속 URL, 노트북 토큰 | `domain-job-notebook` |
| 유저 모델 | `domain-user` |
| 요청 검증 에러(422) → 400 변환 | 첫 API 기능 |
| `web` 타입 | 필요해질 때 |

## 관련 문서
- `CLAUDE.md` 서비스 요구사항
- `backend/CLAUDE.md` 테스트 예외(통합 테스트)
- `docs/overview.md` 3장 구현 방침, 5장 데이터 모델

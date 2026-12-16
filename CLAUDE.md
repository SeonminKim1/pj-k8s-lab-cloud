# CLAUDE.md
이 프로젝트 전체(백엔드·콘솔 공통)에 해당하는 내용만 둔다. 스택 규칙과 각 폴더의 고유 모듈은 하위 폴더의 `CLAUDE.md`에 있다.

**대원칙: 모든 문서는 간결하게 핵심만 쓴다.** 결정·규칙·근거만 남기고, 배경 설명·반복·코드나 다른 문서로 알 수 있는 내용은 쓰지 않는다. 단, 기호로 압축하지 말고 소제목·표·짧은 완결 문장으로 나눠 따라가기 쉽게 쓴다.

## 프로젝트 개요
유저가 콘솔에서 JupyterLab 실습 환경(job)을 만들어 브라우저로 바로 접속하고, 실제로 쓸 수 있었던 시간만큼 초 단위로 과금되며, 한동안 안 쓰면 자동으로 멈추는 멀티테넌트 플랫폼. API는 원하는 상태만 MongoDB에 기록하고, 별도 프로세스인 operator가 클러스터를 그 상태로 맞춘다. 스택: 백엔드 FastAPI + MongoDB + Kubernetes(k3s, 공식 `kubernetes` Python 클라이언트), 콘솔 React + TypeScript.

상위 설계(주제, 기능 계획, 아키텍처, 데이터 모델): `docs/overview.md`. 기능 진행 순서: `docs/roadmap.md`.

## 저장소 구성 (모노레포)
| 폴더 | 내용 | 스택 규칙 |
|---|---|---|
| `backend/` | API + operator (Python, uv) | `backend/CLAUDE.md` → `.claude/stacks/fastapi.md` |
| `console/` | 웹 콘솔 (React, npm) | `console/CLAUDE.md` → `.claude/stacks/react.md` |
| `docs/` | 공통 설계·로드맵과 **모든** 기능 문서(`docs/NNN-<feature-name>/`) | |

- **기능을 시작하기 전에 해당 폴더의 `CLAUDE.md`와 스택 파일을 먼저 읽는다**: `ui-*` 기능은 `console/CLAUDE.md`, 그 밖의 기능(`api-`·`component-`·`domain-`)은 `backend/CLAUDE.md`.
- 스택 파일의 경로(`src/...`, `tests/...`)와 확인 명령(`uv run ...`, `npm run ...`)은 **그 하위 폴더 기준**이다. 예: `backend/src/routers/`, `cd backend && uv run pytest`.
- 기능 문서·브랜치·커밋은 폴더와 상관없이 하나의 흐름이다. API와 화면을 함께 바꾸는 변경은 한 PR에 담을 수 있지만, 기능 문서는 접두사 규칙대로 나눈다.
- 콘솔은 백엔드 API 계약(OpenAPI)을 따른다. 화면 작업 중 API를 바꿔야 하면 백엔드 기능을 먼저 고친다.

## 공통 모듈
- SDD 방식: `sdd-feat` (`.claude/skills/sdd-feat/process.md`). 기능 문서는 `docs/NNN-<feature-name>/`. spec-kit(`sdd-speckit`)은 쓰지 않는다.

## 설계 기록
- 기능을 마칠 때(PR 전) 그 기능의 핵심 설계 고민을 `docs/design-notes.md`에 추가한다. 어려웠던 문제와 버린 선택지가 대상이다. 규칙을 옮겨 적는 것은 대상이 아니다.
- 항목은 **문제 → 선택지 → 결정 → 대가 → 검증** 순서로 쓰고, 상태(**구현** / **설계**)를 붙인다. 테스트나 실측으로 확인한 것만 "구현"이라고 쓴다.
- 문서 맨 위 "이력서 요약"도 함께 고친다. 한 줄에 하나씩, 무엇을 했고 어떻게 확인했는지를 쓴다.
<!-- 이슈 트래커를 쓰면 아래를 채우고 주석을 푼다. 안 쓰면 이 블록을 지운다.
- 이슈 트래커: GitHub Project (SDD 스킬이 `.claude/skills/sdd-feat/tracker-github.md`의 명령으로 연동, 비어 있으면 연동 안 함)
  - owner: `SeonminKim1`
  - Project 번호: `<번호>`, 제목: `<제목>`
-->

## 서비스 요구사항

### 유저·인증
- **인증은 이 API가 직접 한다**: 가입·로그인 후 JWT(Bearer)를 발급하고, 보호된 API는 JWT의 유저만 신뢰한다.
- **토큰**은 access token 하나다. 만료는 기본 1시간(환경 변수로 조정)이고, 갱신(refresh)·서버 측 폐기는 없다. 만료되면 다시 로그인한다.
- **유저 ID**: 네임스페이스 이름에 들어가므로 소문자·숫자·`-`만, 영숫자로 시작·끝, 1~58자. 형식 규칙은 한 곳에만 정의한다. 서버가 랜덤으로 만들고 바꿀 수 없다(개인정보가 리소스 이름에 남지 않게).
- **로그인**은 이메일과 비밀번호로 한다. 이메일은 대소문자를 무시하고 유일하다.
- **비밀번호**는 8~128자다. 해시로만 저장하고, 원문과 해시는 로그·에러 메시지·응답에 남기지 않는다.
- **노트북 접속 토큰**은 서버가 만들고, job 상세에서 소유자에게만 보여 준다.

### 멀티테넌시·제한
- **유저별 네임스페이스**: 유저의 리소스는 모두 전용 네임스페이스 `user-{유저 ID}`에만 둔다. operator가 job을 반영하기 전에 네임스페이스·ResourceQuota·LimitRange·NetworkPolicy를 멱등으로 만든다. NetworkPolicy는 Ingress 컨트롤러(Traefik)에서 오는 트래픽만 받게 해서, 다른 유저의 Pod가 접근하지 못하게 한다. 나가는 트래픽은 막지 않는다.
- **ResourceQuota는 유저당 동시 실행 한도**다. 한도를 넘는 job은 `failed`(한도 초과)가 되고, 한도가 생기면 회복한다.
- **유저당 job 개수 제한**: 삭제되지 않은 job은 10개까지. 동시 요청에서도 넘지 않는다(DB 유니크 제약으로 지킨다). 넘으면 400.
- **이름**: job 이름은 DNS-1035 label, 삭제되지 않은 자기 job끼리 중복 불가. 삭제된 job의 이름은 다시 쓸 수 있지만, operator는 옛 리소스가 정리될 때까지 새 job의 apply를 미룬다.

### API 경로
- 모든 HTTP API는 `/api/v1` 아래에 둔다. 요청·응답 본문은 JSON이다.

### 에러 상태 코드
- 비즈니스 에러는 400(잘못된 요청·규칙 위반·중복·상태 충돌), 401(인증 없음·잘못된 토큰), 404(없음·남의 리소스) 중 하나이고 구분은 `ErrorEnum`의 `code`로 한다. 서버 내부 오류는 500이다.
- 프레임워크가 직접 내는 그 밖의 4xx(405 허용하지 않는 메서드 등)는 상태 코드를 그대로 둔다.
- 남의 job·없음·삭제됨·잘못된 ID는 모두 같은 404로 응답한다(존재 여부를 숨긴다).
- 요청 검증 에러(FastAPI 422)는 필드별 `ErrorEnum` 하나로 바꿔 400으로 응답하고, OpenAPI에서도 422를 없앤다.
- 검증 에러의 응답 본문과 로그에 입력값을 싣지 않는다(비밀번호 원문이 실릴 수 있다).

### 핵심 도메인 — job
- **job**: 유저가 만든 쿠버네티스 리소스 묶음(Deployment + Service + Ingress 등)을 하나로 관리하는 단위. MongoDB에 소유자·템플릿 입력·구성 리소스(매니페스트 원본)·원하는 상태·관찰 상태를 기록한다.
- **템플릿 방식 입력**: 유저는 매니페스트를 보내지 않는다. job 타입(`notebook`이 주력, `web`은 선택)과 그 타입이 허용하는 필드만 보내고 서버가 매니페스트를 만든다. 라벨·네임스페이스·리소스 requests/limits(크기 프리셋)·보안 설정은 서버가 고정한다. 새 구성이 필요하면 타입이나 필드를 추가한다.
- **보안 기본값**: 권한 상승 금지, capabilities 모두 drop, 이미지 `latest` 태그·태그 없음 금지.
- **readinessProbe**: 모든 템플릿에 넣는다. Ready가 `running`과 과금 시작의 기준이다.
- **상태**:
  - `desired_state`(`running`/`stopped`): 유저가 바꾸는 유일한 상태. 중지는 replicas 0(리소스는 유지해 재시작을 빠르게).
  - `status`(`pending`/`running`/`stopped`/`failed`): operator만 바꾼다. 이전 값과 상관없이 `desired_state`와 클러스터 관찰 결과로 매번 다시 계산한다. 실패 사유는 `failed`일 때만 `reason`에 쓴다.
  - 전이: `pending → running ⇄ stopped`, `running → pending`(Ready를 잃음), `stopped → pending`(다시 시작), 어디서든 `failed`.
  - `failed`는 종단 상태가 아니다. 원인이 사라지면 다른 상태로 돌아간다. 클러스터 연결 끊김·5xx 같은 일시적 오류는 상태를 바꾸지 않는다.
  - 삭제: soft delete(`is_deleted`, `deleted_at`). 개수 한도에서 바로 빠지고, 클러스터 정리는 operator가 한다.

### operator 패턴
- MongoDB의 job 문서가 원하는 상태(desired), 클러스터가 실제 상태(actual)다.
- API는 MongoDB에만 쓰고 바로 응답한다. 클러스터에 쓰지 않으며 생성 성공을 보장하지 않는다. 유저는 `status`로 진행을 본다.
- API는 job을 바꿀 때마다 `updated_at`을 갱신한다. operator가 바뀐 job을 찾는 기준이다. operator는 `updated_at`을 바꾸지 않는다.
- 클러스터에 쓰는 것은 operator뿐이다(server-side apply, scale, delete). operator는 API와 **별도 프로세스**이며 하나만 실행한다.
- operator가 만드는 리소스에는 `app.kubernetes.io/managed-by`와 `job-id` 라벨을 붙인다.
- Watch는 이벤트를 놓칠 수 있으므로 주기적으로 전체를 다시 점검(resync)한다. Watch가 끊기면 지수 백오프로 재연결한다.
- soft delete된 job은 구성 리소스가 모두 지워진 것을 확인한 뒤에만 정리 완료로 표시한다(부분 삭제를 남기지 않는다).

### 과금
- **사용 구간**: job이 Ready가 된 시각에 구간을 열고, 중지·삭제·실패·유휴 중지 시각에 닫는다. 요청 시각이 아니라 실제로 쓸 수 있었던 시간이 기준이다.
- **단가**는 구간이 열릴 때 스냅샷한다(단가 변경이 과거 금액에 영향 없음).
- operator 재시작 시 resync에서 열린 구간을 실제 상태와 대조해 닫는다.
- **일 집계**는 닫힌 구간을 날짜(UTC) 경계로 잘라 (유저, job, 날짜) 단위로 upsert한다. 몇 번 다시 돌려도 결과가 같아야 한다(멱등).
- **금액**은 `Decimal`로 계산·저장하고(float 금지), 반올림은 표시할 때만 소수 둘째 자리에서 한다.
- **스토리지(PVC)는 과금하지 않는다**: 컴퓨트 사용 구간만 과금한다.
- 결제는 하지 않는다(사용량 → 금액까지만).

### 시각
- 모든 시각은 UTC, 밀리초 정밀도로 맞춰 저장한다(MongoDB 정밀도와 일치).

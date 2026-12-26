# CLAUDE.md
이 프로젝트 전체(백엔드·콘솔 공통)에 해당하는 내용만 둔다. 스택 규칙과 각 폴더의 고유 모듈은 하위 폴더의 `CLAUDE.md`에 있다.

**대원칙: 모든 문서는 간결하게 핵심만 쓴다.** 결정·규칙·근거만 남기고, 배경 설명·반복·코드나 다른 문서로 알 수 있는 내용은 쓰지 않는다. 단, 기호로 압축하지 말고 소제목·표·짧은 완결 문장으로 나눠 따라가기 쉽게 쓴다.

## 프로젝트 개요
유저가 콘솔에서 JupyterLab 실습 환경(workspace)을 만들어 브라우저로 바로 접속하고, 실제로 쓸 수 있었던 시간만큼 초 단위로 과금되는 멀티테넌트 플랫폼. 30분 동안 쓰지 않으면 operator가 자동으로 멈춘다(`docs/034-component-idle-stop/spec.md`). 원하는 상태는 쿠버네티스 CR(`Tenant`, `Workspace`)에 두고, 별도 프로세스인 operator(kopf)가 클러스터를 그 상태로 맞춘다. DB(PostgreSQL)에는 유저와 과금 데이터만 둔다. 스택: 백엔드 FastAPI + PostgreSQL(SQLAlchemy, Alembic) + Kubernetes(k3s, CRD, kopf, 공식 `kubernetes` Python 클라이언트), 콘솔 React + TypeScript. 배포: 엘리스 클라우드 VM 한 대의 k3s, 로컬은 k3d.

상위 설계(주제, 기능 계획, 아키텍처, 데이터 모델): `docs/overview.md`. 기능 진행 순서: `docs/roadmap.md`.

## 저장소 구성 (모노레포)
| 폴더 | 내용 | 스택 규칙 |
|---|---|---|
| `backend/` | API + operator (Python, uv) | `backend/CLAUDE.md` → `.claude/stacks/fastapi.md` |
| `console/` | 웹 콘솔 (React, npm) | `console/CLAUDE.md` → `.claude/stacks/react.md` |
| `deploy/` | 클러스터 설정: CRD(`crds/`), API·operator 권한(`rbac/api.yaml`·`rbac/operator.yaml`), 로컬 k3d 설치 스크립트(`k3d/install.sh`), 앱 배포 매니페스트(`app/`, kustomize)와 설치 스크립트(`install.sh`, 운영 VM은 `prod.sh`가 이미지 빌드·전송까지 묶는다, `docs/deploy.md`) | 코드와 값 목록이 같아야 한다(`backend/tests/test_crd_schema.py`·`test_deploy_manifests.py`) |
| `docs/` | 공통 설계·로드맵과 **모든** 기능 문서(`docs/NNN-<feature-name>/`) | |

- **기능을 시작하기 전에 해당 폴더의 `CLAUDE.md`와 스택 파일을 먼저 읽는다**: `ui-*` 기능은 `console/CLAUDE.md`, 그 밖의 기능(`api-`·`component-`·`domain-`)은 `backend/CLAUDE.md`.
- 스택 파일의 경로(`src/...`, `tests/...`)와 확인 명령(`uv run ...`, `npm run ...`)은 **그 하위 폴더 기준**이다. 예: `backend/src/routers/`, `cd backend && uv run pytest`.
- 기능 문서·브랜치·커밋은 폴더와 상관없이 하나의 흐름이다. API와 화면을 함께 바꾸는 변경은 한 PR에 담을 수 있지만, 기능 문서는 접두사 규칙대로 나눈다.
- **README는 소개용이다**: 서비스 소개·핵심 기능·아키텍처·데이터 모델·기술적 고민만 짧게 둔다. 실행 방법·환경 변수·API 표·화면 표는 `docs/getting-started.md`에 둔다(SDD의 "README 갱신 대상"은 `docs/getting-started.md`의 표를 고친다).
- 콘솔은 백엔드 API 계약(OpenAPI)을 따른다. 화면 작업 중 API를 바꿔야 하면 백엔드 기능을 먼저 고친다.
- 계약은 `backend/openapi.json`(스냅샷)으로 커밋한다. API를 바꾸면 같은 PR에서 스냅샷을 다시 만들고(`uv run python -m scripts.export_openapi`), 콘솔 대조 테스트(`npm test`)가 통과하도록 콘솔 예시(`console/src/test/apiExamples.ts`)와 코드를 맞춘다(`docs/031-api-openapi-snapshot/spec.md`).

## 공통 모듈
- SDD 방식: `sdd-feat` (`.claude/skills/sdd-feat/process.md`). 기능 문서는 `docs/NNN-<feature-name>/`. spec-kit(`sdd-speckit`)은 쓰지 않는다.

## 설계 기록
- 기능을 마칠 때(PR 전) 그 기능의 핵심 설계 고민을 `docs/design-notes.md`에 추가한다. 어려웠던 문제와 버린 선택지가 대상이다. 규칙을 옮겨 적는 것은 대상이 아니다.
- 항목은 **문제 → 선택지 → 결정 → 대가 → 검증** 순서로 쓰고, 상태(**구현** / **설계**)를 붙인다. 테스트나 실측으로 확인한 것만 "구현"이라고 쓴다.
- 문서 맨 위 "한눈에 보기"도 함께 고친다. 한 줄에 하나씩, 무엇을 했고 어떻게 확인했는지를 쓴다.

## 서비스 요구사항

### 유저·인증
- **인증은 이 API가 직접 한다**: 가입·로그인 후 JWT(Bearer)를 발급하고, 보호된 API는 JWT의 유저만 신뢰한다.
- **토큰**은 access token 하나다. 만료는 기본 1시간(환경 변수로 조정)이고, 갱신(refresh)·서버 측 폐기는 없다. 만료되면 다시 로그인한다.
- **유저 ID**: 네임스페이스 이름에 들어가므로 소문자·숫자·`-`만, 영숫자로 시작·끝, 1~58자. 형식 규칙은 한 곳에만 정의한다. 서버가 랜덤으로 만들고 바꿀 수 없다(개인정보가 리소스 이름에 남지 않게). 예외는 체험 계정의 고정 ID `trial`이다.
- **로그인**은 이메일과 비밀번호로 한다. 이메일은 대소문자를 무시하고 유일하다.
- **체험 계정**: 서비스 전체에 하나이고 방문자 모두가 함께 쓴다. 비밀번호 없는 체험 로그인 API로만 들어가고(이메일·비밀번호 로그인은 실패), 처음 부를 때 만든다. 지우거나 초기화하지 않는다(`docs/045-api-auth-trial-and-rate-limit/spec.md`).
- **시도 제한**: 가입·로그인·체험 로그인은 클라이언트 IP별로, 로그인은 이메일별로도 일정 시간 안의 시도 수를 세고, 넘으면 비밀번호 검증 전에 429로 거절한다. 시도 수는 API 프로세스 메모리에 둔다(API는 하나만 실행). API Pod는 Traefik에서 오는 요청만 받는다(클러스터 안에서 `X-Forwarded-For`로 IP를 위조하지 못하게).
- **비밀번호**는 8~128자다. 해시로만 저장하고, 원문과 해시는 로그·에러 메시지·응답에 남기지 않는다.
- **`Tenant`는 쿼터와 네임스페이스를 가진 계정 단위**다(클러스터 스코프, 이름은 유저 ID). 지금은 유저 하나에 하나다.
- **`Tenant` 상태**(`Pending`/`Ready`/`Failed`)는 operator가 이전 값과 상관없이 매번 관찰 결과로 다시 계산한다. `Failed`도 종단 상태가 아니고, 일시적 오류(연결 끊김, 5xx)는 상태를 바꾸지 않는다.
- **`Tenant`를 지우면** ownerReferences에 따라 유저 네임스페이스와 그 안의 모든 것이 함께 지워진다. 탈퇴 기능이 없어 운영자가 손으로 지울 때만 일어난다.
- **`Tenant`는 가입할 때 만든다**: 유저를 저장(커밋)한 뒤 CR을 만들고, CR 생성이 실패해도 가입은 성공으로 둔다. workspace를 만들 때 `Tenant`가 없으면 멱등으로 다시 만든다(이때는 `Ready`가 아니므로 400 준비 중).
- **노트북 접속 토큰**은 operator가 만들어 Secret에만 둔다. CR·목록 응답·로그에 남기지 않고, 컨테이너에는 Secret 참조로만 넘기며(Pod spec에 원문 금지), workspace 상세에서 소유자에게만 보여 준다.
- **노트북 접속 URL의 호스트는 비밀이 아니다.** 접근 제어는 노트북 토큰이 한다. 토큰이 오가므로 실제 유저에게 열기 전에 TLS(HTTPS)를 붙인다(배포 단계).

### 멀티테넌시·제한
- **유저별 네임스페이스**: 유저의 리소스는 모두 전용 네임스페이스 `user-{유저 ID}`에만 둔다. operator가 `Tenant`를 반영할 때 네임스페이스·ResourceQuota·LimitRange·NetworkPolicy를 멱등으로 만들고, 모두 만든 뒤에만 `Tenant`를 `Ready`로 바꾼다. NetworkPolicy는 Ingress 컨트롤러(Traefik)와 operator에서 오는 트래픽만 받게 해서, 다른 유저의 Pod가 접근하지 못하게 한다. 나가는 트래픽은 막지 않는다.
- **ResourceQuota는 유저당 동시 실행 한도**다. 한도 값은 모든 유저가 같고 operator 환경 변수로 정한다(플랜 없음). 한도를 넘는 workspace는 `Failed`(한도 초과)가 되고, 한도가 생기면 회복한다.
- **workspace 생성은 `Tenant`가 `Ready`일 때만** 받는다. 아니면 400(준비 중). 네임스페이스나 Quota가 아직 없을 때 만들면 개수 제한이 걸리지 않기 때문이다.
- **유저당 workspace 개수 제한**: 10개까지(체험 계정은 1개). 개수만 세는 ResourceQuota(`count/workspaces.k8slab.io`)로 API 서버가 원자적으로 막으므로 동시 요청에서도 넘지 않는다. 넘으면 400. 실행 한도 Quota와 한 객체에 두지 않는다(PVC·Pod 삭제 때 개수가 낮게 다시 세어져 한도가 뚫린다, `docs/design-notes.md` 13.1). 같은 유저가 workspace를 지우는 순간에 만들면 좁은 경합이 남는다. PVC 한도(`TENANT_QUOTA_PVC`)가 개수 한도 이하이면 넘친 것은 PVC를 만들지 못해 실행되지 않는다. 정리 중인 workspace도 지워질 때까지 개수에 들어간다. 그래서 목록에는 상태 `deleting`으로 보인다(상세·삭제는 404).
- **이름**: workspace 이름은 DNS-1035 label이고 CR 이름이다. 자기 workspace끼리 중복 불가. 같은 이름이 정리 중이면 400(중복과 다른 코드).
- **권한 분리**: API의 서비스 계정은 `tenants`·`workspaces` CR을 다루고, 노트북 토큰을 보여 주려고 Secret `get`, 쿼터를 보여 주려고 ResourceQuota `get`만 갖는다(`list`·`watch`·쓰기 없음). 이 두 권한은 클러스터 전체가 아니라 operator가 유저 네임스페이스마다 만드는 RoleBinding으로만 준다. CR의 `status` 서브리소스는 쓰지 못한다. 하위 리소스에 쓰는 것은 operator만 한다. API가 뚫려도 Pod를 직접 만들 수 없다.
- **operator 권한은 클러스터 전체(ClusterRole)다**: 유저 네임스페이스가 가입마다 생기기 때문이다. operator가 뚫리면 모든 네임스페이스에 닿는 대가를, operator가 외부 입력을 직접 받지 않는다는 점으로 받아들인다. 예외는 유휴 판정에 읽는 노트북 응답(유저가 통제하는 서버)뿐이다. 판정에만 쓰고 믿지 않는다(리다이렉트를 따라가지 않고 시간·크기를 묶는다, 034 spec "노트북 응답은 믿지 않는다"). 권한은 기능마다 그 기능이 쓰는 것만 더한다. 단, Secret 권한은 클러스터 전체로 주지 않는다. operator가 유저 네임스페이스마다 자기에게 RoleBinding으로 준다(버그·실수로 시스템 Secret에 닿지 않게. 뚫린 operator는 RoleBinding을 스스로 만들 수 있어 막지 못한다).

### API 경로
- 모든 HTTP API는 `/api/v1` 아래에 둔다. 요청·응답 본문은 JSON이다.
- workspace는 `/api/v1/workspaces/{name}`로 가리킨다(이름이 유저 안에서 유일한 식별자).

### 에러 상태 코드
- 비즈니스 에러는 400(잘못된 요청·규칙 위반·중복·상태 충돌), 401(인증 없음·잘못된 토큰), 404(없음·남의 리소스), 429(시도 제한 초과, `Retry-After` 헤더) 중 하나이고 구분은 `ErrorEnum`의 `code`로 한다. 서버 내부 오류는 500이다. 쿠버네티스 API의 409(이미 있음)와 403(Quota 초과)도 400으로 바꾼다.
- 프레임워크가 직접 내는 그 밖의 4xx(405 허용하지 않는 메서드 등)는 상태 코드를 그대로 둔다.
- 남의 workspace·없음·정리 중·잘못된 이름은 모두 같은 404로 응답한다(존재 여부를 숨긴다). 단, 생성에서 같은 이름이 정리 중인 경우는 위의 400이다.
- 요청 검증 에러(FastAPI 422)는 필드별 `ErrorEnum` 하나로 바꿔 400으로 응답하고, OpenAPI에서도 422를 없앤다.
- 검증 에러의 응답 본문과 로그에 입력값을 싣지 않는다(비밀번호 원문이 실릴 수 있다).

### 핵심 도메인 — workspace
- **workspace**: 유저의 실습 환경 하나. `Workspace` CR(네임스페이스 `user-{유저 ID}`)이고, operator가 만드는 하위 리소스(PVC, Deployment, Service, Ingress, Secret)를 ownerReferences로 묶는다.
- **템플릿 방식 입력**: 유저는 매니페스트를 보내지 않는다. 타입(지금은 `notebook` 하나), 크기 프리셋, 그 타입이 허용하는 필드만 `spec`에 담고, operator가 반영할 때 매니페스트를 만든다. 라벨·네임스페이스·requests/limits·보안 설정은 서버가 고정한다. 새 구성이 필요하면 타입이나 필드를 추가한다(operator의 reconcile 흐름은 고치지 않는다).
- **입력 검증**은 CRD OpenAPI 스키마와 API 양쪽에서 한다. 허용 값 목록(타입·크기·상태)은 코드 한 곳에서 정하고 스키마가 그것과 어긋나지 않게 한다.
- **보안 기본값**: 권한 상승 금지, capabilities 모두 drop, runAsNonRoot, 이미지 `latest` 태그·태그 없음 금지.
- **readinessProbe**: 모든 템플릿에 넣는다. Ready가 `Running`과 과금 시작의 기준이다.
- **상태**:
  - `spec.desiredState`(`Running`/`Stopped`): 유저가 바꾸는 유일한 상태. 중지는 replicas 0(리소스는 유지해 재시작을 빠르게). operator도 유휴 자동 중지에서만 `Stopped`로 바꾼다. 판정 뒤 CR을 다시 읽어 spec이 그대로일 때 resourceVersion 조건 patch로 쓰고(유저 요청을 덮지 않는다), annotation `k8slab.io/idle-stopped-generation`에 그 patch로 오를 generation을 남긴다(값이 지금 generation과 같으면 유휴 중지).
  - `status.phase`(`Pending`/`Running`/`Stopped`/`Failed`): operator만 바꾼다(status 서브리소스). 이전 값과 상관없이 `desiredState`와 클러스터 관찰 결과로 매번 다시 계산한다. 실패 사유는 `Failed`일 때만 `status.reason`에 고정 코드로 쓴다. 반영한 spec은 `status.observedGeneration`으로 알린다.
  - 전이: `Pending → Running ⇄ Stopped`, `Running → Pending`(Ready를 잃음), `Stopped → Pending`(다시 시작), 어디서든 `Failed`.
  - `Failed`는 종단 상태가 아니다. 원인이 사라지면 다른 상태로 돌아간다. 클러스터 연결 끊김·5xx 같은 일시적 오류는 상태를 바꾸지 않는다.
  - API 응답은 지금 계약대로 소문자(`pending` 등)로 바꿔 보여 준다.
- **삭제**: API는 CR을 Foreground 전파로 지운다. 하위 리소스의 ownerReferences에는 `blockOwnerDeletion: true`를 붙인다. operator의 finalizer는 사용 구간을 닫고, 하위 리소스가 하나도 남지 않은 것을 확인한 뒤에 해제한다(`kubectl delete`처럼 Background로 지워도 같다). 예외: operator에게 Secret 권한이 없는 네임스페이스(403)의 토큰 Secret은 확인하지 않는다. 남아 있어도 CR이 사라진 뒤 GC가 지운다(`docs/013-domain-workspace-notebook/spec.md`). 그래서 하위 리소스가 모두 지워진 뒤에 CR이 사라진다. 그 전까지 같은 이름은 다시 쓸 수 없다(부분 삭제와 이름 충돌을 남기지 않는다).

### operator 패턴
- `Workspace`·`Tenant` CR의 `spec`이 원하는 상태(desired), 클러스터가 실제 상태(actual), CR의 `status`가 관찰 결과다.
- API는 CR의 생성·`spec` 변경·삭제만 하고 바로 응답한다. 생성 성공을 보장하지 않으며, 유저는 `status`로 진행을 본다.
- 하위 리소스에 쓰는 것은 operator뿐이다(server-side apply, scale, delete). operator는 kopf로 만들고, API와 **별도 프로세스**이며 하나만 실행한다.
- operator가 만드는 리소스에는 `app.kubernetes.io/managed-by` 라벨과 소유 CR의 ownerReferences를 붙인다.
- Watch 재연결은 kopf에 맡긴다. 이벤트를 놓칠 수 있으므로 객체별 반복 작업(kopf daemon)으로 주기적으로 다시 맞춘다.

### 과금
- **사용 구간**: workspace가 Ready가 된 시각에 구간을 열고, 중지·삭제·실패·유휴 중지·Ready를 잃은 시각에 닫는다(끝 사유 `stopped`·`deleted`·`failed`·`idle`·`interrupted`). 요청 시각이 아니라 실제로 쓸 수 있었던 시간이 기준이다. 끝 시각을 모르면 마지막으로 Ready를 확인한 시각으로 닫는다(더 청구하지 않는 쪽).
- 구간은 CR의 `uid`로 workspace와 잇는다. CR이 지워져도 과금 기록은 남는다.
- **단가**는 구간이 열릴 때 스냅샷한다(단가 변경이 과거 금액에 영향 없음).
- operator 재시작 후 주기적 재확인에서 열린 구간을 실제 상태와 대조해 닫거나 연다.
- **일 집계**는 사용 구간을 한국 날짜(Asia/Seoul) 경계로 잘라 (유저, workspace, 날짜) 단위로 upsert한다. 닫힌 구간은 끝 시각까지, 열린 구간은 마지막 확인 시각까지 잠정으로 넣고 다음 집계에서 다시 계산한다. 몇 번 다시 돌려도 결과가 같아야 한다(멱등).
- **금액**은 정수 원본(`단가(원/시간) × 밀리초`의 합)으로 저장하고 합산한다. 원 단위 금액은 표시할 때 `Decimal`로 3,600,000을 나눠 소수 둘째 자리에서 반올림한다(float 금지).
- **스토리지(PVC)는 과금하지 않는다**: 컴퓨트 사용 구간만 과금한다.
- 결제는 하지 않는다(사용량 → 금액까지만).

### 시각
- 모든 시각은 UTC, 밀리초 정밀도로 맞춰 저장하고 응답한다.
- 날짜·달의 경계(일 집계, 사용량의 달, "이번 달")와 화면에 보이는 시각은 한국 시간(Asia/Seoul) 하나다. 시간대 이름은 백엔드·콘솔에 한 곳씩만 둔다. 유저별 시간대는 없다.
- 일 집계를 만든 시간대는 DB(`daily_usage_basis`)에 남기고, 코드의 시간대와 다르면 operator가 일 집계를 사용 구간에서 다시 만든다(`docs/047-domain-usage-kst-day/spec.md`).

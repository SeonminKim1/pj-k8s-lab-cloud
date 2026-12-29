# 실행 방법 (Getting Started)

로컬에서 백엔드(API·operator)·클러스터(k3d)·콘솔을 띄우고 테스트하는 방법이다. 프로젝트 소개는 `README.md`에 있다. 클러스터에 통째로 배포하는 방법(VM k3s, 로컬 확인용 k3d `k8s-lab-app`)은 `docs/deploy.md`에 있다.

```sh
git submodule update --init   # .claude (ai-shared-dev-toolkit): SDD 프로세스·스택 규칙
```

- 개발 프로세스(SDD): `.claude/skills/sdd-feat/process.md`. 기능은 `/sdd-feat <기능 설명>`으로 진행한다.

## backend
API + operator. Python 3.11+, uv, PostgreSQL(유저·과금), Kubernetes(k3s, CRD `k8slab.io/v1alpha1`).

```sh
# 처음 한 번: 로컬 DB 컨테이너
docker run -d --name k8s-lab-postgres -e POSTGRES_USER=k8s_lab -e POSTGRES_PASSWORD=k8s_lab \
  -e POSTGRES_DB=k8s_lab -p 127.0.0.1:5432:5432 postgres:17

cd backend && uv sync
cd backend && uv run alembic upgrade head            # 스키마 마이그레이션. API 기동 전에, 스키마가 바뀔 때마다
export JWT_SECRET_KEY=$(openssl rand -hex 32)       # 필수. 없거나 32바이트 미만이면 기동 실패
cd backend && uv run uvicorn src.main:app --reload   # → http://localhost:8000/docs
cd backend && uv run ruff check . && uv run ruff format . && uv run pytest
```

- API는 기동할 때 스키마를 만들지 않고 PostgreSQL 연결만 확인한다. 마이그레이션 없이 띄우면 유저 요청이 500으로 실패한다.
- 새 마이그레이션: `uv run alembic revision --autogenerate --rev-id 0002 -m "설명"` → op 확인 → `uv run ruff check --fix . && uv run ruff format .`

**통합 테스트**: 동시성 규칙(개수 제한, 이름·이메일 중복), 마이그레이션, 가입·로그인 흐름, 과금 저장(사용 구간·일 집계)은 실제 DB(위 PostgreSQL 컨테이너)로 확인한다. 기본 `pytest`에서는 빠진다.

```sh
cd backend && uv run pytest -m integration   # -m 없이 경로만 주면 모두 제외된다
```

- 테스트 전용 DB `k8s_lab_test`(PostgreSQL)를 쓰고 테스트마다 비운다. PostgreSQL 테스트 DB는 없으면 만들고, 세션마다 스키마를 지운 뒤 마이그레이션을 적용한다. 개발 DB(`k8s_lab`)는 건드리지 않는다(이름이 같으면 테스트가 실패한다).
- 다른 서버를 쓰려면 `DATABASE_TEST_URL`을 지정한다.

**로컬 클러스터(k3d)**: CRD(`Tenant`·`Workspace`)와 API·operator 서비스 계정 권한을 설치한다. k3d·kubectl·Docker가 필요하다.

```sh
deploy/k3d/install.sh                      # 클러스터 k8s-lab이 없으면 만들고 설치. 여러 번 실행해도 된다
kubectl get k8slab -A                      # Tenant·Workspace 함께 보기
cd backend && uv run pytest -m k8s         # 클러스터 테스트(CRD 검증, 권한, Quota 개수 제한, operator, NetworkPolicy, 사용 구간)
```

- CRD를 처음 설치하면 Quota 컨트롤러가 새 리소스를 알아챌 때까지 기다리느라 5분쯤 걸린다(그 전에는 workspace 생성이 거절된다). 노트북 이미지(약 580MB)도 모든 노드에 미리 받는다(처음 약 3분). 이미 설치돼 있으면 몇 초면 끝난다.
- 노트북 접속은 호스트 8080 포트(k3d 로드밸런서 → Traefik)로 연다. 스크립트는 클러스터가 없을 때만 포트를 달므로, 8080 매핑이 없는 옛 클러스터는 `k3d cluster delete k8s-lab` 후 다시 만든다.
- 컨텍스트가 `k3d-k8s-lab`이 아니면 스크립트와 클러스터 테스트 모두 멈춘다.
- 클러스터 테스트는 `user-t*`·`t*-client` 네임스페이스, `t*` Tenant, `kube-system`·`k8slab-system`의 `t*` Pod만 만들고 지운다. NetworkPolicy 테스트는 처음 한 번 `busybox` 이미지를 받는다.
- operator 테스트는 operator를 직접 띄운다. 로컬 operator를 켜 둔 채 돌리지 않는다(operator가 둘이 된다).
- operator가 PostgreSQL 테스트 DB(`DATABASE_TEST_URL`, 통합 테스트와 같은 DB)에 붙으므로 클러스터 테스트에도 PostgreSQL이 떠 있어야 한다.

**operator**: `Tenant`를 보고 유저 네임스페이스와 그 안의 Quota·LimitRange·NetworkPolicy·RoleBinding을 맞춘다. `Workspace`를 보고 PVC·Deployment·Service를 맞추고(`desiredState=Stopped`면 replicas 0) 상태(`Pending`/`Running`/`Stopped`/`Failed`)를 쓴다. 반영 결과로 PostgreSQL에 사용 구간(과금)을 열고 닫는다. API와 별도 프로세스이고 하나만 실행한다. 로컬에서 띄우면 kubeconfig의 현재 컨텍스트로 붙는다(배포에서는 클러스터 안에서 돈다).

```sh
cd backend && uv run python -m kopf run --standalone --all-namespaces -m src.operators.main
```

- `kopf` 명령 대신 `python -m kopf`로 띄운다(`src`를 찾으려면 현재 폴더가 경로에 있어야 한다).
- kopf가 `Tenant`·`Workspace`에 finalizer를 붙인다. operator가 꺼져 있으면 삭제가 operator가 돌아올 때까지 멈춘다. `Workspace`는 operator가 하위 리소스를 모두 지운 뒤에 사라진다.
- 설정 값이 틀리면 시작하자마자 끝난다.

### 환경 변수
API와 operator가 함께 읽는다. 설명이 "operator."로 시작하는 것은 operator만 쓴다.

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `DATABASE_URL` | `postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab` | PostgreSQL 접속 URL(SQLAlchemy 형식). API·operator·`alembic`이 함께 쓴다. operator는 시작할 때 연결을 확인하고 실패하면 끝난다 |
| `DATABASE_CONNECT_TIMEOUT_S` | `5` | PostgreSQL 연결을 맺는 최대 대기 시간(초, 2 미만은 2). 넘으면 기동·요청 실패 |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `5000` | API 쿼리 하나의 최대 실행 시간(ms). 넘으면 500. 마이그레이션에는 걸지 않는다 |
| `PASSWORD_HASH_CONCURRENCY` | `4` | 동시에 도는 비밀번호 해시·검증 수(해시 전용 스레드 수). 해시 한 번에 메모리 64MiB를 쓰고, 워커 프로세스마다 따로 센다 |
| `JWT_SECRET_KEY` | 없음(필수) | access token 서명 키(HS256). UTF-8 32바이트 이상. 바꾸면 발급된 토큰이 모두 무효가 된다 |
| `JWT_EXPIRE_MINUTES` | `60` | access token 만료(분). 1~1440 |
| `AUTH_IP_LIMIT` | `20` | 가입·로그인·체험 로그인을 합친 IP별 시도 한도(창 안). 1~1000. 넘으면 비밀번호 검증 전에 429 |
| `AUTH_IP_WINDOW_S` | `60` | IP별 시도 창(초). 1~86400 |
| `AUTH_EMAIL_LIMIT` | `10` | 로그인의 이메일별 시도 한도(창 안). 1~1000 |
| `AUTH_EMAIL_WINDOW_S` | `900` | 이메일별 시도 창(초). 1~86400 |
| `FORWARDED_ALLOW_IPS` | `127.0.0.1,::1` | uvicorn이 읽는다. `X-Forwarded-For`·`X-Forwarded-Proto`를 믿을 프록시 주소. 배포는 Pod 대역 `10.42.0.0/16`. `*`로 두면 클라이언트 IP를 위조할 수 있다 |
| `K8S_REQUEST_TIMEOUT_S` | `5` | 쿠버네티스 API 요청 하나의 전체 시간(초). 0보다 커야 한다. 자동 재시도는 하지 않는다. API·operator는 기동할 때 클러스터 안이면 서비스 계정, 밖이면 kubeconfig의 현재 컨텍스트를 읽고, 읽지 못하면 기동이 실패한다(연결 확인은 하지 않는다) |
| `TENANT_QUOTA_CPU` | `4` | operator. 유저당 동시 실행 CPU 한도(Quota `requests.cpu`·`limits.cpu`, 쿠버네티스 수량) |
| `TENANT_QUOTA_MEMORY` | `8Gi` | operator. 유저당 메모리 한도(Quota `requests.memory`·`limits.memory`) |
| `TENANT_QUOTA_STORAGE` | `100Gi` | operator. 유저당 PVC 용량 합계 한도(Quota `requests.storage`) |
| `TENANT_QUOTA_PVC` | `10` | operator. 유저당 PVC 개수 한도 |
| `INGRESS_NAMESPACE` | `kube-system` | operator. 유저 Pod로 들어오는 트래픽을 허용할 Ingress 컨트롤러의 네임스페이스 |
| `INGRESS_POD_LABEL` | `app.kubernetes.io/name=traefik` | operator. Ingress 컨트롤러 Pod 라벨(`키=값` 하나) |
| `OPERATOR_RECONCILE_INTERVAL_S` | `60` | operator. `Ready`·`Failed`인 `Tenant`, `Running`·`Stopped`·`Failed`인 `Workspace`를 다시 맞추는 주기(초). `Workspace`의 spec 변경은 주기를 기다리지 않는다 |
| `OPERATOR_RETRY_S` | `2` | operator. `Pending`이나 오류 뒤 다시 시도하기까지(초). `Workspace` 삭제 중 하위 리소스가 사라졌는지 다시 보는 간격이기도 하다 |
| `OPERATOR_USAGE_SWEEP_INTERVAL_S` | `300` | operator. CR이 사라진 열린 사용 구간을 찾아 닫는 주기(초). 시작 때 한 번 바로 돈다. `OPERATOR_RECONCILE_INTERVAL_S`의 2배 이상이어야 한다 |
| `OPERATOR_BILLING_INTERVAL_S` | `300` | operator. 사용 구간을 한국 날짜별로 잘라 `daily_usage`에 반영하는 일 집계 주기(초). 시작 때 한 번 바로 돈다. 0보다 커야 한다 |
| `OPERATOR_IDLE_TIMEOUT_S` | `1800` | operator. 유휴 자동 중지 시간(초). 노트북의 마지막 활동(JupyterLab 기준, busy 커널은 활동)이 이만큼 지나면 멈춘다. 0보다 크고 1년(31536000) 이하여야 한다 |
| `OPERATOR_NOTEBOOK_ENDPOINT` | 빈 값 | operator. 유휴 확인에서 노트북에 붙는 주소. 비우면 클러스터 안 Service 주소(배포 기본). 클러스터 밖 operator(클러스터 테스트)만 `http://127.0.0.1:8080`처럼 경로 없는 주소를 주고 workspace 호스트를 `Host` 헤더로 붙인다 |
| `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S` | `300` | operator. Pod가 노드에 배치되지 못한 채 이 시간(초)이 지나면 `Failed`(`unschedulable`). 0보다 커야 한다 |
| `WORKSPACE_HOST_DOMAIN` | `127.0.0.1.sslip.io` | operator. 노트북 호스트 `w{16진수 16자}.{도메인}`의 뒤 부분(와일드카드 DNS). 소문자 DNS 이름, 200자 이하 |
| `WORKSPACE_URL_SCHEME` | `http` | operator. `status.url`의 scheme(`http`·`https`). Ingress에 TLS를 넣지는 않는다 |
| `WORKSPACE_URL_PORT` | `8080` | operator. `status.url`의 포트. 기본 포트(80·443)면 빈 값으로 둔다(값을 주면 URL에 `:443`처럼 붙는다) |

### API

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/v1/auth/signup` | 가입. 그 유저의 `Tenant`도 만든다(실패해도 가입은 성공). 유저 정보만 돌려주고 토큰은 주지 않는다. IP별 시도 제한(넘으면 429, `Retry-After`) |
| POST | `/api/v1/auth/login` | 로그인. access token(JWT) 발급. IP별·이메일별 시도 제한 |
| POST | `/api/v1/auth/trial` | 체험 계정 로그인. 공용 체험 계정(`trial`, 한도는 일반 유저와 같다)의 access token 발급. 없으면 만든다. 요청 본문 없음, IP별 시도 제한 |
| GET | `/api/v1/users/me` | 내 정보 조회(Bearer 토큰 필요) |
| POST | `/api/v1/workspaces` | workspace 생성(Bearer 토큰 필요). `Workspace` CR을 만들고 `pending`으로 바로 응답. 계정(`Tenant`)이 준비 전이면 400 |
| GET | `/api/v1/workspaces` | 내 workspace 목록(Bearer 토큰 필요). 정리 중(`deleting`)까지 최신순으로, `status`로 거르기. 접속 URL(`url`)을 싣고 노트북 토큰은 싣지 않는다. 멈춘 workspace는 이유(`stop_reason`: 유휴 자동 중지 `idle`, 그 밖 `user`)를 싣는다(모든 workspace 응답 공통) |
| GET | `/api/v1/workspaces/{name}` | 내 workspace 상세(Bearer 토큰 필요). 접속 URL과 노트북 토큰(`token`, 아직 없으면 null)을 싣고 `{url}lab?token={token}`으로 연다. 캐시 금지(`no-store`). 없음·남의 것·정리 중·잘못된 이름은 같은 404 |
| DELETE | `/api/v1/workspaces/{name}` | 내 workspace 삭제(Bearer 토큰 필요). CR을 Foreground로 지우고 본문 없이 204. 없음·남의 것·정리 중·잘못된 이름은 같은 404 |
| POST | `/api/v1/workspaces/{name}/stop` | 내 workspace 중지(Bearer 토큰 필요). `desired_state`만 `stopped`로 바꾸고 200. Pod는 operator가 내리고 디스크는 남는다. 이미 `stopped`를 원하는 상태면 바꾸지 않고 200. 없음·남의 것·정리 중·잘못된 이름은 같은 404 |
| POST | `/api/v1/workspaces/{name}/start` | 내 workspace 시작(Bearer 토큰 필요). `desired_state`만 `running`으로 바꾸고 200. Pod가 Ready가 되면 `running`. 그 밖은 중지와 같다 |
| GET | `/api/v1/usage` | 내 사용량 조회(Bearer 토큰 필요). `month`(`YYYY-MM`, 한국 시간, 생략하면 이번 달)의 일별(모든 날짜, 안 쓴 날은 0)·workspace별·월 합계. 금액은 원 단위 문자열(`"250.00"`), 합계마다 한 번만 반올림. 실행 중인 workspace의 최근 값은 몇 분 늦은 잠정 값 |
| GET | `/api/v1/workspace-sizes` | 크기 프리셋 목록(Bearer 토큰 필요). 크기마다 사양(밀리코어·바이트 정수)과 지금 기준 시간당 단가(원), 생성의 기본 크기. 스토리지는 과금하지 않는다 |
| GET | `/api/v1/quota` | 내 쿼터 조회(Bearer 토큰 필요). workspace 개수·CPU(밀리코어)·메모리(바이트)의 한도와 사용량. 값은 유저 네임스페이스 ResourceQuota의 `status`이고, 계정이 준비되기 전에는 400(`tenant_not_ready`) |

API를 더하면 이 표를 고친다. 코드 규칙: `.claude/stacks/fastapi.md`.

## console
웹 콘솔. Node.js 20.19+ (또는 22.12+), npm.

```sh
cd console && npm install
cd console && npm run dev   # → http://localhost:5173 (/api는 http://localhost:8000 백엔드로 넘긴다)
cd console && npm run lint && npm run format && npm run typecheck && npm test
cd console && npm run build && npm run preview
```

환경 변수는 없다. 더하더라도 `VITE_` 값은 브라우저에 노출되므로 비밀 값은 넣지 않는다.

- 콘솔과 API는 같은 출처다. 개발 서버(`npm run dev`, `npm run preview`)는 `/api`를 `http://localhost:8000`으로 넘기므로 백엔드를 먼저 띄운다. 백엔드가 꺼져 있으면 네트워크 오류 문구가 보인다.

### E2E 테스트
로컬 k3d 앱 배포(`deploy/install.sh local`, `docs/deploy.md`)에 실제 브라우저로 붙는다. 배포 전에 손으로 돌린다.

```sh
deploy/install.sh local          # 저장소 루트에서. 콘솔·API·operator를 지금 코드로 다시 띄운다
cd console
npx playwright install chromium  # 처음 한 번
npm run e2e                      # 약 30초
```

- **흐름**: 새 유저로 가입 → 만들기 → 실행 중 → JupyterLab 열기 → 중지 → 사용량 표에 잡힘 → 삭제. 실패해도 workspace는 지운다. 유저와 `Tenant`는 남는다.
- **겹침 검사**: 목록 API 응답만 가로채 30자 이름과 가장 긴 실패 사유를 띄우고, 360px·1280px에서 목록·상세의 페이지 넘침, 이웃한 표 칸의 겹침, 칸 밖으로 나간 글자, 제목과 버튼의 겹침, 목록에서 연 실패 사유 풍선이 화면 안인지를 본다.
- 대상은 `E2E_BASE_URL`(기본 `http://k8slab.127.0.0.1.sslip.io:8081`)로 바꿀 수 있지만 로컬만 쓴다. 닿지 않으면 테스트를 돌리지 않고 안내 문구로 실패한다.
- 실패하면 `console/test-results/`에 trace와 스크린샷이 남는다(`npx playwright show-trace <경로>`).
- 판정 함수(`e2e/support/layoutRules.ts`)의 테스트는 `npm test`에 들어 있다.

### 화면
화면을 더하면 이 표를 고친다.

| 경로 | 설명 |
|---|---|
| `/login` | 로그인. 아래 "체험하기"는 가입 없이 공용 체험 계정으로 들어간다(방문자 모두가 한 계정을 함께 쓴다). 로그인 상태면 `/`로 보낸다. 로그인이 필요한 화면에서 왔으면 로그인 뒤 그 화면으로 돌아간다 |
| `/signup` | 가입(이메일, 비밀번호 8~128자, 비밀번호 확인). 가입하면 바로 로그인해 `/`로 간다 |
| (콘솔 레이아웃) | 로그인 필요 화면 공통. 상단바(제품 이름(누르면 목록), 이번 달 사용 금액, 사람 아이콘 계정 메뉴: 이메일(체험 계정은 "체험 계정")·사용량 보기·로그아웃), 사이드바(메뉴 Workspace·사용량·요금, 실행 현황 카드: Workspace·CPU·메모리의 "사용량 / 한도" 진행 바 세 줄과 "실행 중 N개 · 시간당 X원"), 화면마다 제목(상세 화면은 위에 "Workspace / 이름" 브레드크럼). 768px 미만에서는 사이드바를 메뉴 버튼으로 펼치고 상단바는 제품 이름 없이 로고만 보인다. workspace 목록 폴링과 쿼터(`GET /api/v1/quota`, 목록이 바뀌었거나 30초가 지난 목록 응답에서만 다시 부름)는 레이아웃이 하고 화면이 나눠 쓴다. 토큰이 만료·거절되면 로그인 화면으로 보낸다 |
| `/` | 내 workspace 목록(로그인 필요). 비어 있으면 안내와 "workspace 만들기" 버튼. 열 폭이 고정된 표(이름(앞에 Jupyter 로고, 상세 링크, 길면 말줄임과 툴팁)·상태(실패·유휴 자동 중지면 배지 옆 ⓘ, 올리면 잠깐·누르면 고정으로 문장을 연다)·인스턴스 유형(단계 막대·이름 태그)·CPU·메모리·만든 시각(정확한 한국 시각)), 이름 검색·상태 필터·인스턴스 유형 필터와 조건 지우기(`?q=&status=&size=`), 열 머리 정렬(이름·상태·만든 시각, `?sort=`, 기본 최신순), 행의 주 버튼("↗ 열기": 새 탭, 또는 "▶ 시작")과 `⋯` 메뉴(중지·삭제), 이름을 입력해 확인하는 삭제 모달. 동작 결과는 오른쪽 아래 토스트(실패는 다시 시도, 중지는 사용량 보기). 목록 위 안내 띠(자동 중지·한도 초과 자동 시작·파일 보존과 "요금 보기" 링크). 좁은 화면에서는 표만 가로로 스크롤한다. 바뀌는 중인 항목이 있으면 5초, 없으면 30초마다 다시 불러오고(레이아웃 폴링), 탭이 숨으면 멈춘다. 조건 줄 오른쪽 끝에 "자동 새로 고침"과 다음 새로 고침까지 줄어드는 막대(간격은 막대 시간으로만 보인다)(움직임 줄이기 설정이면 글자만) |
| `/workspaces/{name}` | workspace 상세(로그인 필요). 상태 배지와 목록과 같은 주 버튼·`⋯` 메뉴, 실패 사유(굵은 짧은 사유 + 문장)나 유휴 자동 중지 안내 띠, 개요(타입·인스턴스 유형·CPU·메모리·디스크·시간당 요금·만든 시각), 접속(쓰는 법, URL·토큰 값 칸과 복사 버튼. 토큰은 가려 보이지 않고, 복사하면 버튼이 2초 동안 "복사됨"), 이번 달 사용(시간·금액, 머리에 사용량 보기 링크, 같은 이름을 다시 만들어 가를 수 없으면 사용량 화면 안내). 상태는 레이아웃 목록 폴링에서 읽는다. 없는 이름은 "찾을 수 없어요"와 목록 링크. 삭제가 받아들여지면 목록으로 옮겨 토스트를 띄운다 |
| (만들기 대화상자) | 목록 제목 옆 "만들기"로 연다(경로 없음). 이름과 인스턴스 유형(사양·시간당 가격은 크기 목록 API 값)을 골라 notebook workspace를 만든다. 이름 형식은 서버가 판정해 이름 칸에 보인다. 만들면 닫히고 목록에 "준비 중"으로 보인다 |
| `/usage` | 내 사용량(로그인 필요). 맨 위 "지금 실행 중인 자원"(Workspace 개수·동시 실행 CPU·메모리의 사용량 / 한도, 남은 양, 진행 바. 한도에 닿으면 숫자·문장·막대가 한도 닿음 색(테라코타). 달과 무관한 지금 값). 점선 아래 "월 사용량" 영역: 머리에 달 이동 줄(‹ 달 › ↻ 아이콘 버튼, 불러오는 동안 ↻가 돈다), 차트 카드(머리에 한 달(한국 날짜)의 월 합계, 일별 금액 막대 차트(툴팁에 시간·금액), 날짜별 값 표), workspace별 합계(금액과 그 달 금액 비중). `?month=YYYY-MM`으로 지난 달을 보고 이전·다음 달로 옮긴다(이번 달 뒤로는 못 감). 폴링하지 않고 새로 고침으로 다시 읽는다. 차트(recharts)는 이 화면에 들어갈 때만 받는다 |
| `/pricing` | 요금(로그인 필요). "인스턴스 유형별 요금" 표(인스턴스 유형·CPU·메모리·디스크·시간당 요금·지금 남은 동시 실행 한도로 더 실행할 수 있는 개수)와 표 아래 쿼터 상태 한 줄, "과금 방식"(초 단위 과금, 중지·디스크, 자동 중지, 한국 시간·반영 지연과 사용량 보기 링크). 크기 목록은 레이아웃이 받은 것을 쓰고, 없을 때만 직접 부른다 |

코드 규칙: `.claude/stacks/react.md`. 빌드 `npm run build` → `dist`. 배포: `docs/deploy.md`.

## API 계약 스냅샷
백엔드 OpenAPI를 `backend/openapi.json`으로 커밋한다. API의 응답·요청 모양을 바꿨으면 같은 PR에서 다음을 한다.

```sh
cd backend && uv run python -m scripts.export_openapi   # 스냅샷 다시 만들기(DB·클러스터 필요 없음)
cd console && npm test                                   # 콘솔 예시가 새 계약과 맞는지
```

- 백엔드 `uv run pytest`는 스냅샷이 코드와 다르면 실패한다.
- 콘솔 `npm test`는 `console/src/test/apiExamples.ts`의 예시를 스냅샷과 대조한다. 스키마에 없는 필드, 빠진 필드(선택 필드 포함), 다른 타입·허용 값이면 실패한다.

## CI
`.github/workflows/ci.yml`이 PR과 `main` push마다 돈다(public 저장소라 GitHub Actions 비용 없음).

| job | 하는 것 |
|---|---|
| `backend` | `ruff check`·`ruff format --check`, 단위 테스트(OpenAPI 스냅샷 비교 포함), PostgreSQL 17 서비스 컨테이너로 통합 테스트(`-m integration`) |
| `console` | `npm run lint`·`format:check`·`typecheck`·`test`(OpenAPI 스냅샷과 예시 대조 포함)·`build` |

- k3d 클러스터 테스트(`-m k8s`, 약 6분)와 E2E 테스트(`npm run e2e`)는 CI에서 돌리지 않는다. 배포 전에 로컬에서 돌린다.
- 테스트 명령을 바꾸면 이 workflow도 함께 고친다.

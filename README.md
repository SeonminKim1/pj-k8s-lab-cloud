## k8s-lab-cloud

[![CI](https://github.com/SeonminKim1/pj-k8s-lab-cloud/actions/workflows/ci.yml/badge.svg)](https://github.com/SeonminKim1/pj-k8s-lab-cloud/actions/workflows/ci.yml)

웹 콘솔에서 JupyterLab 실습 환경(workspace)을 만들어 브라우저로 바로 접속하고,<br>
**실제로 쓸 수 있었던 시간만큼 초 단위로 과금**됩니다.<br>
원하는 상태는 쿠버네티스 CR에 두고, 별도 프로세스인 operator가 클러스터를 그 상태로 맞춥니다.

| 항목 | 내용                                                                                                                                                                                                                        |
|:---:|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 기간 · 인원 | 2026.12.09 ~ 2026.12.27 (약 3주) · 1인                                                                                                                                                                                       |
| 담당 | 설계, 백엔드(API · operator), 프론트(콘솔), 클러스터 구성 전체                                                                                                                                                                              |
| 기술 스택 | • 백엔드: Python 3.11, FastAPI, PostgreSQL 17(SQLAlchemy · Alembic)<br>• 쿠버네티스: k3s, CRD, kopf operator<br>• 프론트: React 19, TypeScript                                                                                       |
| 상태 | • 완료 · 공개 중: [k8slabs.cloud](https://k8slabs.cloud) (엘리스 클라우드 VM 1대의 k3s)<br>• 만약 서버가 접속되지 않으면 [🎬 시연](#-시연) 영상을 참고해 주세요                                                                                                  |
| 개발 방식 | • SDD(Spec-Driven Development): 기능마다 문서로 먼저 합의한 뒤 구현<br>• 직접 만들어 관리하는 Claude Code 스킬 모음([ai-shared-dev-toolkit](https://github.com/SeonminKim1/ai-shared-dev-toolkit))을 서브모듈로 사용<br>• 자세한 흐름: [🧭 개발 흐름과 문서](#-개발-흐름과-문서) |

<br>

### 🎬 시연
---

**직접 써 보기: https://k8slabs.cloud**<br>
로그인 화면의 "체험하기"로 가입 없이 들어갑니다.<br>
(운영 비용 때문에 서버를 켜 둔 동안만 열립니다. **접속되지 않으면 아래 시연 영상을 봐 주세요.)**

https://github.com/user-attachments/assets/a5a9b87c-7084-4053-a6cf-21efd8e53428

**흐름**: 체험 로그인 → workspace 만들기 → JupyterLab에서 코드 실행 → 중지 → 사용량 · 요금 확인 → 삭제<br>
<sub>운영 VM에서 녹화 · 1.2배속 · 주황 테두리는 지금 볼 곳</sub>

<br>

### ✨ 핵심 기능
---

| 기능 | &#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8239;&#8239;&#8239;&#8239;&#8239;내용&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8239;&#8239;&#8239;&#8239;&#8239; |
|:---:|---|
| **선언형 제어** | • API는 CR(`Tenant`, `Workspace`)에 원하는 상태만 쓰고 바로 응답<br>• operator가 하위 리소스를 맞추므로, 이벤트를 놓치거나 재시작해도 결국 일치 |
| **멀티테넌트 격리** | • 가입하면 유저 전용 네임스페이스에 Quota · LimitRange · NetworkPolicy · RoleBinding 생성<br>• API에는 Pod를 직접 만들 권한이 없음 |
| **과금** | • Pod가 Ready인 구간만 초 단위로 기록하고, 한국 날짜 단위로 멱등 집계<br>• 금액은 정수(`단가 × 밀리초`)로 저장해 float 오차 없음 |
| **workspace** | • 만들기 · 열기 · 중지 · 시작 · 삭제, 크기는 small · medium · large<br>• 중지하면 replicas 0(디스크 유지)<br>• 30분 동안 쓰지 않으면 operator가 자동 중지(실행 중인 셀은 쓰는 중으로 봄)<br>• 유저당 10개 제한은 ResourceQuota가 원자적으로 지킴 |
| **체험 · 보호** | • 가입 없이 "체험하기"로 공용 체험 계정에 입장<br>• 가입 · 로그인 시도 수를 IP별 · 이메일별로 세어 넘으면 429로 거절 |
| **노트북 접속** | • workspace별 접속 URL과 토큰<br>• 토큰은 Secret에만 두고, 상세 API로 소유자에게만 보임 |
| **콘솔** | • workspace 목록(검색 · 필터 · 정렬) · 상단바 이번 달 금액 · 상세 · 만들기, 월 사용량 차트 · 쿼터<br>• 실패 · 자동 중지 이유 안내, 상태가 바뀌는 동안 자동 새로 고침, 시각은 한국 시간 |

<br>

### 🏗 아키텍처
---

#### ① 전체 구성
API는 **원하는 상태(CR)만 기록**하고, operator가 클러스터를 그 상태로 맞춥니다.<br>
PostgreSQL에는 유저와 과금 기록만 두고, workspace 목록 · 상태는 CR이 원본입니다.

![전체 구성](docs/architecture/01-overview.svg)

#### ② workspace 생성 흐름
operator가 Watch(+ 60초 재확인)로 CR을 받아 하위 리소스를 server-side apply하고,<br>
Pod가 Ready가 되면 status를 `Running`으로 바꿉니다.

![workspace 생성 흐름](docs/architecture/02-declarative-flow.svg)

#### ③ workspace 상태
상태는 이전 값과 상관없이 매번 다시 계산하므로, `Failed`도 원인이 사라지면 회복합니다.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Pending: 생성
    Pending --> Running: Pod Ready (과금 시작)
    Running --> Stopped: 중지 · 30분 유휴
    Stopped --> Pending: 시작
    Running --> Pending: Ready 잃음
    Pending --> Failed: 한도 초과 등
    Running --> Failed
    Failed --> Pending: 원인 해소
```

#### ④ 배포 구조
엘리스 클라우드 VM 한 대의 k3s에 올립니다. 와일드카드 인증서(`*.ws.k8slabs.cloud`) 한 장으로<br>
workspace마다 새로 생기는 노트북 주소를 operator 수정 없이 HTTPS로 엽니다.<br>
배포는 맥에서 `deploy/prod.sh release` 하나입니다([`deploy.md`](docs/deploy.md)).

![배포 구조](docs/architecture/06-deployment.svg)

<details>
<summary>테넌트 격리 · 과금 흐름 그림</summary>

#### 테넌트 격리
가입하면 operator가 유저 네임스페이스와 Quota · LimitRange · NetworkPolicy · RoleBinding을 만들고,<br>
다른 유저의 Pod는 NetworkPolicy가 막습니다.

![테넌트 격리](docs/architecture/03-tenant-isolation.svg)

#### 과금 흐름
operator가 Pod의 Ready 구간을 사용 구간으로 기록하고, 한국 날짜 단위로 일 집계해 사용량 API가 보여 줍니다.

![과금 흐름](docs/architecture/05-billing.svg)

</details>

<br>

### 🗄 데이터 모델 (PostgreSQL)
---

```mermaid
erDiagram
    direction LR
    users ||..o{ usage_segments : "owner_id"
    usage_segments }o..o{ daily_usage : "일 집계"
    users {
        string id PK
        string email UK
        string password_hash
    }
    usage_segments {
        bigint id PK
        string owner_id
        string workspace_uid
        int unit_price "단가 스냅샷"
        timestamp started_at "Ready 시각"
        timestamp ended_at "열린 구간은 NULL"
    }
    daily_usage {
        string workspace_uid PK
        date usage_date PK
        string owner_id
        bigint usage_ms
        bigint price_ms "정수 금액 원본"
    }
```

<br>

### 💡 기술적 고민
---

아키텍처 · 동시성 · 보안 · API · 콘솔 · 배포 전반의 판단은 [설계 고민 기록](docs/design-notes.md)에 있습니다.

| # | 문제 | 해결 |
|:---:|---|---|
| 1 | 직접 만든 operator가<br>쿠버네티스 기능을<br>다시 만들고 있었음 | • MongoDB 기반으로 직접 만들던 변경 감지 · 삭제 정리 · 개수 제한을<br>&nbsp;&nbsp;&nbsp;CRD · finalizer · ResourceQuota · kopf로 대체<br>• DB(PostgreSQL)에는 유저 · 과금만 둠 ([1.2](docs/design-notes.md#12-원하는-상태를-mongodb에서-crd로-옮긴다--구현)) |
| 2 | 개수 한도가 가끔 뚫려<br>11번째 생성이 통과 | • 한 Quota에 같이 있던 개수가 PVC · Pod 삭제 때 낮게 다시 세어지는 문제를 확인<br>• 개수 전용 Quota로 나누고, 다시 합치면 실패하는 회귀 테스트 추가 ([13.1](docs/design-notes.md#131-quota-개수-한도가-가끔-뚫린다--구현)) |
| 3 | `kubectl delete`에서<br>GC와 finalizer가<br>서로를 기다려 멈춤 | • API(Foreground)와 달리 `kubectl delete`(Background)에서 멈추는 문제를 확인<br>• operator가 소유 uid를 확인해 하위 리소스를 직접 지우도록 변경 ([10.1](docs/design-notes.md#101-삭제를-gc에-맡기면-kubectl-delete가-멈춘다--구현)) |
| 4 | 가입(DB)과 `Tenant` CR<br>생성을 한 트랜잭션으로<br>묶을 수 없음 | • 가입은 성공시키고, workspace를 만들 때 `Tenant`를 멱등으로 다시 만들어 보정<br>• 클러스터가 느릴 때 가입이 함께 느려지지 않게 클라이언트의 숨은 재시도를 끔 ([4.5](docs/design-notes.md#45-가입과-tenant-생성은-한-트랜잭션이-아니다--구현)) |
| 5 | operator가 꺼진 사이<br>과금 구간의 끝 시각을 모름 | • 시작은 Pod가 Ready가 된 시각, 끝을 모르면 마지막으로 확인한 시각으로 닫음<br>• 모르는 구간은 청구하지 않는 쪽(**덜 청구**)으로 정함 ([17.1](docs/design-notes.md#171-끝-시각을-무엇으로-정하나--구현)) |
| 6 | IP별 시도 제한이<br>클러스터 안에서 뚫림 | • 노트북 Pod에서 API를 직접 불러 `X-Forwarded-For`를 위조할 수 있는 문제를 확인<br>• API Pod에 Traefik에서 오는 요청만 받는 NetworkPolicy를 붙임 ([45.1](docs/design-notes.md#451-ip-시도-제한을-무엇이-뚫나--구현)) |
| 7 | 유휴 자동 중지에서<br>확인 요청 자체가<br>활동으로 기록됨 | • JupyterLab의 마지막 활동 시각과 커널 상태(busy)로 "쓰는 중"을 판정<br>• 확인 요청이 활동으로 기록되는 문제를 `no_track_activity`로 막음 ([35.2](docs/design-notes.md#352-확인하는-요청이-활동이-된다--구현)) |

<br>

### ✅ 테스트 및 검증
---

- 자동화 테스트는 백엔드 약 1,470개(실제 PostgreSQL · k3d 클러스터 통합 테스트 약 190개 포함), 콘솔 약 1,560개입니다.
- PR마다 GitHub Actions가 lint와 단위 · PostgreSQL 통합 테스트를 돌립니다.
- k3d 클러스터 테스트와 E2E 테스트(가입부터 삭제까지, 모바일 · 데스크톱 화면 겹침 검사)는 배포 전에 로컬에서 돌립니다.
- 보안 · 동시성 테스트는 코드를 일부러 망가뜨려 **테스트가 실제로 실패하는지**(변이 검사)도 확인했습니다.

| 검증 대상 | &#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8239;&#8239;&#8239;검증 시나리오 → 확인한 것&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8199;&#8239;&#8239;&#8239; |
|:---:|---|
| **동시성** | 개수 한도보다 많은 생성 요청, 같은 이메일 가입을 동시에 보냄<br>→ 한도만큼만 만들어지고, 같은 이메일은 하나만 가입됨 |
| **권한 · 격리** | API 서비스 계정 권한으로 호출, 다른 네임스페이스의 Pod에서 workspace로 접속<br>→ API는 남의 Secret을 읽거나 Pod를 만들 수 없고, 다른 유저의 Pod는 접속하지 못함 |
| **operator** | 실제 operator를 띄워 생성 · 중지 · 삭제, operator 재시작, 하위 리소스를 손으로 바꿈<br>→ 매번 CR에 적힌 상태로 다시 맞춰짐 |
| **유휴 자동 중지** | 유휴 시간을 짧게 둔 클러스터에서 그냥 둠, 셀을 실행해 둠<br>→ 그냥 두면 멈추고, 셀이 도는 동안은 멈추지 않음 |
| **과금** | 구간 열기 · 닫기, 자정을 넘는 구간, 같은 집계를 다시 실행<br>→ 날짜별로 나뉘어 쌓이고, 몇 번 다시 돌려도 금액이 같음 |
| **노트북 접속** | Ingress로 맞는 토큰 · 틀린 토큰 요청, CR · Pod · 로그를 검사<br>→ 맞는 토큰만 열리고, CR · Pod · 로그 어디에도 토큰 원문이 없음 |
| **API 계약** | 백엔드 응답 필드 이름 하나를 바꿈<br>→ 백엔드 OpenAPI 스냅샷 테스트와 콘솔의 요청 · 응답 예시 대조 테스트가 둘 다 실패 |
| **콘솔** | 실제 API · k3d에 붙여 화면을 조작(좁은 모바일 화면, 키보드만 사용)<br>→ 상태 변화가 폴링으로 화면에 반영되고, 키보드만으로도 조작됨 |

<br>

### 🧭 개발 흐름과 문서
---

| 순서 (기간) | 한 일 | 문서 |
|:---:|---|:---:|
| 1. 설계<br>(12/9 · 1일) | • 범위 · 핵심 결정 · 아키텍처 · 데이터 모델을 먼저 정함(설계 개요)<br>• 기능 순서를 정함(로드맵)<br>• [`/sdd-init-fastapi`](https://github.com/SeonminKim1/ai-shared-dev-toolkit/tree/main/skills/sdd-init-fastapi) · [`/sdd-init-react`](https://github.com/SeonminKim1/ai-shared-dev-toolkit/tree/main/skills/sdd-init-react)로<br>&nbsp;&nbsp;&nbsp;백엔드 · 프론트 뼈대를 만듦<br>• 서비스 요구사항을 `CLAUDE.md` 한 곳에 모음<br>&nbsp;&nbsp;&nbsp;(사람과 AI가 같은 규칙으로 작업) | [`overview.md`](docs/overview.md)<br>[`roadmap.md`](docs/roadmap.md)<br>[`CLAUDE.md`](CLAUDE.md) |
| 2. 기능 구현<br>(12/10~12/27) | • [`/sdd-feat`](https://github.com/SeonminKim1/ai-shared-dev-toolkit/tree/main/skills/sdd-feat)로 기능을 하나씩 진행<br>&nbsp;&nbsp;&nbsp;(기능 하나 = 문서 폴더 · 브랜치 · PR 하나)<br>• 기능마다 PRD(왜 · 무엇을) → SPEC(동작) → PLAN(바꿀 코드)<br>&nbsp;&nbsp;&nbsp;→ TASK(작업 순서) → IMPLEMENT(구현 기록)를 씀<br>• TASK 단위로 구현 · 커밋<br>• **단계마다 맥락 없는 AI 서브에이전트가 독립 리뷰**<br>&nbsp;&nbsp;&nbsp;**→ 사람이 확인한 뒤 넘어감**<br>• 마일스톤마다 실제 화면 · API · DB로 확인하고 넘어감 | [`018-api-usage/`](docs/018-api-usage/)<br>(기능 문서 예시) |
| 3. 배포 · 공개<br>(12/23~12/27) | • 엘리스 클라우드 VM 한 대의 k3s에 배포(12/23)<br>• 체험 계정 · 시도 제한 등 공개 준비를 마치고<br>&nbsp;&nbsp;&nbsp;시연 영상과 함께 공개(12/27) | [`deploy.md`](docs/deploy.md) |
| 4. 기록<br>(기능마다) | • 어려웠던 문제를 남김(설계 고민 기록)<br>&nbsp;&nbsp;&nbsp;문제 → 선택지 → 결정 → 대가 → 검증 순서<br>• 개발 방식과 방향을 바꾼 결정도 남김(만든 과정) | [`design-notes.md`](docs/design-notes.md)<br>[`process-notes.md`](docs/process-notes.md) |

<br>

### 📁 폴더 구조
---

```
├── backend/                 # API + operator (같은 코드, 엔트리포인트만 다름)
│   └── src/                 # routers · services · repository · models · operators(kopf)
├── console/                 # React 콘솔: pages → hooks → lib / data
├── deploy/                  # CRD · RBAC · 배포 매니페스트(kustomize) · 설치 스크립트
├── docs/
│   ├── overview.md          # 설계 개요: 범위, 핵심 결정과 이유, 아키텍처, 데이터 모델
│   ├── roadmap.md           # 로드맵: 단계별 기능 순서와 진행
│   ├── design-notes.md      # 설계 고민 기록: 문제 → 선택지 → 결정 → 대가 → 검증
│   ├── process-notes.md     # 만든 과정: 개발 방식, 방향을 바꾼 결정, 일하는 방식 규칙
│   ├── getting-started.md   # 실행 방법: 로컬 실행, 테스트, 환경 변수, API · 화면 목록
│   ├── deploy.md            # 운영 배포: VM k3s 설치, 다시 배포, VM 끄고 켜기
│   ├── architecture/        # 아키텍처 그림(SVG)과 원본(JSON), /arch-diagram으로 생성
│   ├── mockups/             # 화면 시안(HTML)
│   └── NNN-<기능>/          # 기능별 prd · spec · plan · task · implement
├── .claude/                 # 서브모듈 ai-shared-dev-toolkit(직접 관리): SDD 스킬 · 스택 규칙
└── CLAUDE.md                # 서비스 요구사항: 사람과 AI가 함께 따르는 규칙
```

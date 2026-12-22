# k8s-lab-cloud

웹 콘솔에서 JupyterLab 실습 환경(workspace)을 만들어 브라우저로 바로 접속하고,<br>
**실제로 쓸 수 있었던 시간만큼 초 단위로 과금**됩니다.<br>
원하는 상태는 쿠버네티스 CR에 두고, 별도 프로세스인 operator가 클러스터를 그 상태로 맞춥니다.

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-k3s%20·%20CRD%20·%20kopf-326CE5?logo=kubernetes&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19%20·%20TypeScript-61DAFB?logo=react&logoColor=black)

| 항목 | 내용 |
|---|---|
| 주제 | 쿠버네티스 Operator로 만든 멀티테넌트 JupyterLab 실습 환경 플랫폼 |
| 기간 · 인원 | 2026년 12월 · 1인 (API · operator · 콘솔 · 클러스터) |
| 진행 · 배포 | 핵심 기능 25개 완료, 로컬 k3d 클러스터에서 검증 · 클라우드 배포 준비 중 |
| 실행 | [개발 가이드](docs/development.md): PostgreSQL → k3d 클러스터 → API → operator → 콘솔 |
| 개발 방식 | 문서 기반 SDD(Spec-Driven Development). 흐름과 문서는 아래 표<br>[`/sdd-feat`](https://github.com/SeonminKim1/ai-shared-dev-toolkit/tree/main/skills/sdd-feat): 직접 만든 Claude Code 스킬. 기능 하나를 PRD → SPEC → PLAN → TASK → IMPLEMENT로 진행하고, 단계마다 문서를 확인받은 뒤 넘어간다 |

### 개발 흐름과 문서

| 순서 · 기간 | 한 일 | 문서 |
|---|---|---|
| 1. 설계<br>12/9 · 1일 | 주제 · 범위, 핵심 결정과 이유, 아키텍처 · 데이터 모델을 먼저 정함 | [설계 개요](docs/overview.md) |
| 2. 규칙<br>12/9 · 1일, 이후 계속 보완 | 서비스 요구사항(인증 · 격리 · 상태 · 과금 · 에러 코드)을 한 곳에 정리.<br>사람과 AI가 같은 규칙을 보고 작업 | [CLAUDE.md](CLAUDE.md) |
| 3. 로드맵<br>12/9 · 1일 | 전체를 단계(기반 → CRD 전환 → 중지·시작 → 노트북 접속 → 과금 → 콘솔 → 배포)와<br>기능 25개로 나누고 순서를 정함 | [로드맵](docs/roadmap.md) |
| 4. 기능 구현<br>12/10 ~ 12/22 · 약 2주 | `/sdd-feat`로 기능마다 PRD → SPEC → PLAN → TASK를 쓰고, TASK 단위로 구현 · 커밋.<br>독립 리뷰어(AI 서브에이전트)가 문서와 코드를 검토.<br>중간(12/16)에 원하는 상태를 MongoDB에서 CRD로 옮기는 방향 전환을 한 번 거침 | [기능 문서 예시: 사용량 API](docs/018-api-usage/) |
| 5. 설계 기록<br>기능마다 | 기능을 마칠 때 어려웠던 문제를<br>문제 → 선택지 → 결정 → 대가 → 검증 순서로 남김 | [설계 고민 기록](docs/design-notes.md) |

## ✨ 핵심 기능

| 기능 | 내용 |
|---|---|
| **선언형 제어** | API는 CR(`Tenant`, `Workspace`)에 원하는 상태만 쓰고 바로 응답합니다.<br>operator가 하위 리소스를 맞추므로, 이벤트를 놓치거나 재시작해도 결국 일치합니다 |
| **멀티테넌트 격리** | 가입하면 유저 전용 네임스페이스에 Quota · LimitRange · NetworkPolicy · RoleBinding이 생깁니다.<br>API에는 Pod를 직접 만들 권한이 없습니다 |
| **과금** | Pod가 Ready인 구간만 초 단위로 기록하고, UTC 일 단위로 멱등 집계합니다.<br>금액은 정수(`단가 × 밀리초`)로 저장해 float 오차가 없습니다 |
| **workspace** | 만들기 · 열기 · 중지 · 시작 · 삭제. 크기 프리셋 3종, 중지하면 replicas 0(디스크 유지).<br>유저당 10개 제한은 ResourceQuota가 원자적으로 지킵니다 |
| **노트북 접속** | workspace별 URL과 토큰.<br>토큰은 Secret에만 두고, 상세 API로 소유자에게만 보입니다 |
| **콘솔** | 가입 · 로그인, workspace 목록(상태 폴링) · 만들기, 월 사용량 차트 |

## 🏗 아키텍처

### 전체 구성
API는 **원하는 상태(CR)만 기록**하고, operator가 클러스터를 그 상태로 맞춥니다.<br>
PostgreSQL에는 유저와 과금 기록만 두고, workspace 목록 · 상태는 CR이 원본입니다.

![전체 구성](docs/architecture/01-overview.png)

### workspace 생성 흐름
API는 CR을 쓰고 바로 `pending`으로 응답합니다.<br>
operator가 Watch(+ 60초 재확인)로 받아 하위 리소스를 server-side apply하고,<br>
Pod가 Ready가 되면 status를 `Running`으로 바꿉니다.

![선언형 제어](docs/architecture/02-declarative-flow.png)

### workspace 상태

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Pending: 생성
    Pending --> Running: Pod Ready (과금 시작)
    Running --> Stopped: 중지
    Stopped --> Pending: 시작
    Running --> Pending: Ready 잃음
    Pending --> Failed: 한도 초과 등
    Failed --> Pending: 원인 해소
```

## 🗄 데이터 모델 (PostgreSQL)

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
        string workspace_uid
        int unit_price "단가 스냅샷"
        timestamp started_at "Ready 시각"
        timestamp ended_at "열린 구간은 NULL"
    }
    daily_usage {
        string workspace_uid PK
        date usage_date PK
        bigint usage_ms
        bigint price_ms "정수 금액 원본"
    }
```

## 💡 기술적 고민

중요한 것부터 적었습니다. 전체는 [설계 고민 기록](docs/design-notes.md)에 있습니다.

| 문제 | 해결 · 검증 |
|---|---|
| 개수 한도가 가끔 뚫려<br>11번째 생성이 통과 | 한 Quota의 개수가 PVC · Pod 삭제 때 낮게 다시 세어지는 것을 찾아 개수 전용 Quota로 분리.<br>재현 6번 중 4번 → 0번 |
| `kubectl delete`에서 GC와 finalizer가<br>서로를 기다려 멈춤 | operator가 소유 uid와 precondition으로 직접 삭제.<br>두 삭제 방식 모두 클러스터 테스트로 확인 |
| 과금 구간이 operator<br>관찰 주기만큼 어긋남 | 시작은 Pod의 Ready 전이 시각,<br>끝을 모르면 마지막 확인 시각으로 닫음(덜 청구하는 쪽) |
| 가입(DB)과 `Tenant` CR 생성을<br>한 트랜잭션으로 묶을 수 없음 | 가입은 성공시키고, workspace 생성 때 멱등으로 보정.<br>클러스터가 닿지 않아도 가입이 1.07초에 끝남 |
| 중지 요청이 operator<br>반복 주기(60초)를 기다림 | 객체별 daemon을 event handler가 깨우게 해<br>반영 0.2초 |

## ✅ 테스트 및 검증

백엔드 약 1,150개(실제 PostgreSQL · k3d 클러스터 통합 테스트 약 150개 포함), 콘솔(프론트엔드) 약 700개의 자동화 테스트를 구축했습니다.

| 검증 대상 | 무엇을 확인했나 (검증 시나리오 → 방어 로직 확인) |
|---|---|
| **동시성** | 다수 요청이 동시에 리소스 생성 및 가입을 시도하는 경합(Race Condition) 상황 테스트<br>→ 생성 개수 한도 초과 차단 및 이름 · 이메일 중복 방지 정합성 확인 |
| **권한 · 격리** | 서비스 계정(SA) 가장으로 API 호출, 출처 Pod별 인바운드/아웃바운드 패킷 전송 테스트<br>→ 타 사용자 Secret · Pod 접근 원천 차단 및 NetworkPolicy 격리 방어 로직 확인 |
| **Operator** | 실제 Operator 구동 환경에서 생성 · 중지 · 삭제, 장애 복구, 수동 임의 변경(Drift) 유발<br>→ 미반영 상태 자동 복구(Self-healing) 및 선언된 스펙으로 강제 원복 확인 |
| **과금 정산** | 구간 열기 · 닫기, 자정 등 날짜 경계 분할, 동일 데이터 중복 집계, 소수점 반올림 경계 테스트<br>→ 과금 누락 · 이중 청구 방지 및 멱등성(Idempotency) 보장 확인 |
| **노트북 접속** | Traefik Ingress 경유 시 유효/무효 토큰 요청 및 내부 리소스 · 로그 전체 스캔<br>→ 비인가 트래픽 차단 및 CR · Pod · 로그 내 토큰 원문 유출 방지 확인 |
| **콘솔 (UI)** | 비동기 상태 전이 · 폴링 · 요청 취소, 실제 API · k3d 연동 E2E(360px 모바일 뷰, 키보드 전용 조작)<br>→ 예외 상태에서의 UI 깨짐 방지 및 웹 접근성 · 반응형 동작 무결성 확인 |

보안 · 동시성 테스트는 코드를 일부러 망가뜨려 **테스트가 실제로 실패하는지**(변이 검사)도 확인했습니다.

## 📁 폴더 구조

```
├── backend/                 # API + operator (같은 코드, 엔트리포인트만 다름)
│   └── src/                 # routers · services · repository · models · operators(kopf)
├── console/                 # React 콘솔: pages → hooks → lib / data
├── deploy/                  # CRD · RBAC · 로컬 k3d 설치 스크립트
├── docs/
│   ├── overview.md          # 설계 개요: 범위, 핵심 결정과 이유, 아키텍처, 데이터 모델
│   ├── roadmap.md           # 로드맵: 단계와 기능 25개의 순서 · 진행
│   ├── design-notes.md      # 설계 고민 기록: 문제 → 선택지 → 결정 → 대가 → 검증
│   ├── development.md       # 개발 가이드: 실행 방법, 환경 변수, API · 화면 목록
│   ├── architecture/        # 아키텍처 그림
│   └── NNN-<기능>/          # 기능별 prd · spec · plan · task · implement (23개)
└── CLAUDE.md                # 서비스 요구사항 · 규칙 (사람과 AI 공통)
```

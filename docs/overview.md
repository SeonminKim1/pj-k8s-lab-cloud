# 개요 — 멀티테넌트 실습 환경 플랫폼

모든 기능 문서(`docs/NNN-<feature-name>/`)의 상위 문서. 서비스 규칙은 `CLAUDE.md` "서비스 요구사항", 기능별 진행은 `docs/roadmap.md`.

## 1. 주제
유저가 콘솔에서 **JupyterLab 실습 환경**을 만들어 브라우저로 바로 접속하고, 쓴 만큼 **초 단위로 과금**되는 멀티테넌트 플랫폼. 30분 동안 쓰지 않으면 **자동으로 멈춘다**.

| 영역 | 하는 것 |
|---|---|
| 실습 환경 | JupyterLab 노트북 템플릿, workspace별 접속 URL |
| 과금 | Ready부터 멈출 때까지 초 단위 적재 → 일 단위 멱등 집계 |
| 리소스 관리 | 유저별 네임스페이스·ResourceQuota·NetworkPolicy, 최소 권한 RBAC, operator가 CR에 맞춰 계속 맞춤 |
| 인증 | 가입·로그인·JWT, 노트북 토큰은 본인에게만 |
| 화면 | React·TypeScript 콘솔: 생성 → 준비 중 → 열기까지 한 화면 |
| 안정성 | 이벤트 유실·operator 재시작에도 결국 일치 |
| 비용 | 유휴 자동 중지로 낭비되는 과금·자원 회수 |

### 범위 원칙: 핵심 기능 최소화
클라우드 실습 플랫폼의 핵심(API, 리소스 관리, 과금, 인증)에 해당하는 기능만 만든다. 흔히 있는 기능이어도 핵심이 아니면 넣지 않는다(예: 요금제·플랜, 두 번째 workspace 타입). 확장(Tier 2·3)은 핵심이 끝난 뒤 선택한다.

### 교체 가능하게 둔 것
이 프로젝트는 "멀티테넌트 실습 환경 플랫폼"이고, JupyterLab은 첫 번째 workspace 타입이며 배포 클라우드도 하나의 선택이다. 둘 다 바꿀 수 있게 설계를 유지한다.

| 교체 대상 | 지금 | 코드가 가정하는 것 | 바꿀 때 고칠 곳 |
|---|---|---|---|
| 배포 플랫폼 | 엘리스 클라우드 C-4(4코어, 8GB) VM 한 대 + k3s | VM 위 k3s만. 클라우드 회사 API는 쓰지 않는다 | 배포 절차(`docs/deploy.md`): VM, 방화벽, 공인 IP(접속 URL), 디스크, Quota 값 |
| 실습 환경(타입) | JupyterLab(`notebook`) | 계속 떠 있는 웹 환경 하나. Pod 하나(replicas 0/1), Ready가 되면 쓸 수 있음, 작업 파일은 PVC | CRD의 `spec.type` enum, 타입 → 매니페스트 렌더러 등록(이미지·포트·readiness 경로·작업 디렉터리), 접속 인증 방식(Jupyter는 토큰 등) |

- **Jupyter에 묶인 곳**: 노트북 토큰·접속 URL(`domain-workspace-notebook`), 유휴 판정에 쓰는 JupyterLab `/api/status`·`/api/kernels`(`component-idle-stop`). 타입을 늘리면 타입별로 인증과 활동 측정 방법을 정한다.
- **reconcile 흐름·상태·과금은 타입을 모른다.** 렌더러가 만든 매니페스트를 apply하고 Ready를 본다. operator에 타입 전용 분기를 넣지 않는다.
- **맞지 않는 워크로드**: 한 번 돌고 끝나는 배치 작업(상태에 `Completed`가 없다), 여러 Pod가 함께 도는 환경. 필요하면 상태 모델부터 다시 정한다.

## 2. 핵심 결정
| 구분 | 결정 | 이유 |
|---|---|---|
| 제어 방식 | 선언형: API는 원하는 상태만 기록, operator가 클러스터를 맞춤 | 이벤트 유실·재시작에도 결국 일치. 부분 실패 롤백이 필요 없음 |
| 원하는 상태 저장소 | CRD(`Tenant`, `Workspace`) | spec/status 분리, finalizer, ownerReferences GC, kubectl 가시성을 쿠버네티스가 제공. 버린 MongoDB 안은 `docs/design-notes.md` 1.2 |
| DB | PostgreSQL — 유저, 사용 구간, 일 집계만 | etcd는 쿼리·집계·이력용이 아님. 과금은 부분 유니크 인덱스·배타 제약·`ON CONFLICT` upsert가 맞음 |
| operator | Python kopf, API와 별도 프로세스, 하나만 | Watch 재연결·finalizer·객체별 반복 작업(daemon)을 프레임워크에 맡기고 reconcile 판단에 집중 |
| 개수 제한 | 개수 전용 ResourceQuota `count/workspaces.<group>: 10` | API 서버가 원자적으로 막음. 앱 코드에 잠금이 없음. 실행 한도 Quota와 나눈다(design-notes 13.1) |
| 삭제 | Foreground 삭제 + finalizer(사용 구간 닫기) + ownerReferences GC | 부분 삭제·같은 이름 충돌이 남지 않음 |
| 권한 | API 서비스 계정은 `tenants`·`workspaces` CR과, 유저 네임스페이스 RoleBinding으로 받은 Secret·ResourceQuota `get`만. operator는 하위 리소스까지 | 최소 권한. API가 뚫려도 Pod를 만들 수 없음 |
| 과금 기준 | Ready 시각부터 | 이미지 pull 지연·실패 시간을 과금하지 않음 |
| 금액 정밀도 | 단가는 정수(원/시간). 금액은 정수 원본(`단가 × 밀리초`의 합)으로 저장·합산하고, 표시할 때만 `Decimal`로 나눠 소수 둘째 자리 반올림(ROUND_HALF_UP) | float 오차가 없고, `단가 × 시간 / 1시간`이 무한소수여도 저장·기간 합계가 정확함 |
| 중지 | replicas 0, 리소스 유지 | 재시작이 빠르고 중지 중엔 과금 없음 |
| 스토리지 과금 | 하지 않음. 컴퓨트(Ready 구간)만 과금 | 구간·집계 모델을 단순하게. 대가: 중지된 workspace가 디스크를 계속 차지해도 비용이 없음. 개수 제한과 고정 용량으로 총량을 묶음 |
| 인증 | API 안에 가입·로그인·JWT | 외부 인증 서비스 없이 최소 구현 |
| 배포 | 엘리스 클라우드 C-4 VM 한 대 + k3s, 로컬은 k3d | 같은 k3s 계열로 로컬과 배포 차이를 줄임 |
| 개발 방식 | `/sdd-feat` (PRD → SPEC → PLAN → TASK → IMPLEMENT) | 기능 문서는 `docs/NNN-<feature-name>/` |

## 3. 구현 방침
기능 SPEC·PLAN에서 따로 고민하지 않고 따른다.

| 방침 | 기능 |
|---|---|
| 유저 ID·DNS-1035 이름·이미지 참조·env 이름 형식 규칙은 한 모듈(`models/k8s_names.py`)에만 | `domain-job` |
| 템플릿 → 매니페스트는 순수 함수. 타입 추가 시 enum·스펙 모델·렌더러를 함께 늘림 | `domain-job`, `domain-workspace-crd` |
| 422 → 필드별 `ErrorEnum` 400 변환(`core/exception/validation.py`) | 첫 API |
| workspace 목록은 페이지 없이 전체(최대 10개)를 최신순으로, `status` 필터. 응답은 객체로 감싸 나중에 페이지 필드를 더할 수 있게 | `api-job-list` |
| kopf의 진행 상태는 annotations에 저장하고, handler는 값을 반환하지 않는다. CRD의 `status`는 스키마에 정의한 필드만 쓴다(정의 안 한 필드는 API 서버가 지운다) | `component-operator-tenant` |
| CR 읽기·쓰기는 저장소(`repository/`), 하위 리소스 조작은 `services/k8s_service.py`에서만. API와 operator는 각자 필요한 권한만 가진 서비스 계정으로 붙는다 | `domain-workspace-crd` |

## 4. 기능 계획
`/sdd-feat` 단위 목록과 진행 상태는 `docs/roadmap.md`.

### Tier 1 — 핵심
단계 번호는 `docs/roadmap.md`와 같다.

| # | 단계 | 기능 | 핵심 포인트 |
|---|---|---|---|
| 1 | 기반 | 가입·로그인(JWT), notebook 템플릿 → 매니페스트, job API | MongoDB로 만든 뒤 2단계에서 옮김 |
| 2 | 전환 | 유저 저장소를 PostgreSQL로, CRD 정의, job API를 workspace CR 조작으로. operator: tenant(NS·Quota·LimitRange·NetworkPolicy), workspace reconcile(server-side apply, ownerReferences, Ready → `Running`, finalizer) | 규칙과 응답 모양은 유지하고 저장소만 바꿈. 이벤트 유실·재시작에도 결국 일치, 부분 삭제 없음 |
| 3 | lifecycle | 중지·시작: `spec.desiredState`만 바꾸고 응답 | 리소스 유지로 빠른 재시작 |
| 4 | notebook | workspace별 URL(Traefik Ingress, 로컬은 sslip.io · 운영은 `*.ws.k8slabs.cloud`), operator가 만든 노트북 토큰 | 토큰은 본인에게만 |
| 5 | metering | Ready에 구간 열기, 중지·삭제·실패에 닫기. 재확인 때 열린 구간 대조 | 단가는 구간 시작 시 스냅샷 |
| 6 | billing | 구간(열린 구간은 마지막 확인 시각까지 잠정)을 한국 날짜로 잘라 `daily_usage` upsert, 사용량 조회 API | 재실행해도 결과 같음, 자정 걸친 구간 분할 |
| 7 | console | 로그인 / 환경 목록 / 만들기 / 열기·중지·시작·삭제 / 사용량 차트 | 생성 → 준비 중 → "열기" 기다림을 화면으로 |
| 8 | 배포 | 엘리스 클라우드 C-4 + k3s | |
| 9 | 콘솔 개편 | 디자인 기준, 사이드바·표·상세·쿼터 화면 | 화면마다 돈과 여유를 문장으로 |
| 10 | 검증 자동화 | CI(lint·단위·통합), 로컬 E2E 테스트, OpenAPI 계약 스냅샷 | 테스트가 저절로 돌고, 브라우저에서만 보이는 버그를 잡음 |

### Tier 2 — 확장
| 기능 | 목적 | 상태 |
|---|---|---|
| 유휴 자동 중지: operator가 반영할 때 JupyterLab `/api/status`의<br>마지막 활동 시각과 busy 커널을 확인해<br>30분 무활동이면 `desiredState=Stopped`(구간은 `idle`) | 비용 절감 | 구현 |
| 유휴 중지 표시: API 응답(`stop_reason`)과 콘솔에 자동 중지 안내 | 멈춘 이유를 유저가 알게 | 구현 |
| API 스레드 풀 포화 실측:<br>가짜 쿠버네티스 호출에 지연을 넣고 동시 생성 요청 | 설계 기록 11.1의 대가 확인 | 구현 |

**콘솔 다듬기(2026-12-25)**: VM에서 목록 화면을 써 보고 나온 불편을 고쳤다. 상단바 계정 메뉴, 상태 칸의 짧은 사유와 ⓘ 풍선, 크기별 실행 여유 안내, 열 머리 정렬·크기 필터(`docs/roadmap.md` "콘솔 다듬기").

**콘솔 디자인 다듬기(2026-12-25)**: 콘솔 다듬기를 VM에서 써 보고 합의한 시안 v6대로 모양과 글을 다듬었다. 상태 배지 폭·색, 이번 달 사용 열, 제품 이름 링크와 사이드바 요약 카드, 안내 글 강조와 사용량 달 이동 아이콘 버튼(`docs/roadmap.md` "콘솔 디자인 다듬기").

**공개 준비(2026-12-26)**: 링크를 공개하기 전에 공용 체험 계정("체험하기"), 가입·로그인 시도 제한, 한국 시간 일 집계·표시, 동작 결과 토스트와 목록 안내 띠를 더하고, 유저당 실행 한도를 CPU 4·메모리 8Gi로 올렸다. 시연 영상은 README에 있다(`docs/roadmap.md` "공개 준비").

Tier 2 재검토(2026-12-24)에서 로그인 시도 제한·GPU 모사·operator 지표·부하 측정을 Tier 3으로 옮겼다(`docs/roadmap.md` "나중에"). 로그인 시도 제한은 공개 준비에서 다시 꺼내 구현했다.

### Tier 3 — 하지 않고 남긴 것
- GPU 모사: 확장 리소스 등록, `gpu` 프리셋, GPU Quota·단가
- 관측: operator 지표 `/metrics`
- 부하 측정: k3d에서 50~100개 동시 생성 → Running까지 p50/p95(노드 용량을 재게 되어 미룸)
- Quota·limits가 노드 cgroup(`cpu.max`, `memory.max`)으로 걸리는지 확인
- 선불 크레딧: 사용량만큼 차감, 0이면 자동 중지
- SSE 상태 갱신

### 하지 않는 것
실제 GPU, VM, 멀티 클러스터, 관리자 콘솔, 결제.

## 5. 아키텍처
![아키텍처](architecture/architecture.svg)

한 장에 모두 담은 그림이라, 처음 볼 때는 아래 관점별 그림을 순서대로 본다.

| 그림 | 보여 주는 것 |
|---|---|
| [① 전체 구성](architecture/01-overview.svg) | API·operator·DB·쿠버네티스가 각각 무엇을 하나 |
| [② 선언형 제어](architecture/02-declarative-flow.svg) | workspace 생성 요청 하나가 흘러가는 순서(1~8) |
| [③ 테넌트 격리](architecture/03-tenant-isolation.svg) | 가입하면 생기는 유저 네임스페이스와 NetworkPolicy |
| [④ workspace](architecture/04-workspace-resources.svg) | 하위 리소스와 브라우저 접속 경로 |
| [⑤ 과금](architecture/05-billing.svg) | 사용 구간 → 일 집계 → 사용량 조회 |
| [⑥ 배포 구조](architecture/06-deployment.svg) | VM 한 대의 k3s, 도메인 · 인증서, 맥에서 배포 |

그림 원본은 `docs/architecture/<이름>.json`(내용·배치)과 `<이름>.logos.json`(기술 로고)이고, 구성이 바뀌면 `/arch-diagram`(`.claude/skills/arch-diagram`)으로 다시 만든다. SVG는 손으로 고치지 않는다.

- API와 operator는 같은 코드(`backend/src/`)를 쓰고 엔트리포인트만 다르다(`src/main.py`, `src/operators/main.py`).
- operator가 죽어 있어도 API는 CR을 받아 두고, operator가 돌아오면 밀린 것을 맞춘다.

### CRD (`k8slab.io/v1alpha1`, 상세는 `docs/008-domain-workspace-crd/spec.md`)
| CR | 스코프 | spec | status |
|---|---|---|---|
| `Tenant` | 클러스터, 이름 = 유저 ID | 없음(한도는 모든 유저 공통, operator 환경 변수) | `phase`(`Pending`/`Ready`/`Failed`), `namespace`, `reason` |
| `Workspace` | 네임스페이스 `user-{유저 ID}` | `type`, `size`(둘 다 변경 불가), `desiredState` | `phase`, `reason`, `observedGeneration`, `url`(접속 URL) |

노트북 접속 토큰은 CR에 넣지 않고 operator가 만든 Secret에만 둔다.

### 데이터 모델 (PostgreSQL)
| 테이블 | 주요 컬럼 | 제약 |
|---|---|---|
| `users` | id(유저 ID), email, password_hash, created_at | 기본 키 `pk_users`, email 유니크 `uq_users_email` |
| `usage_segments` | id, workspace_uid, owner_id, workspace_name, size, unit_price, started_at, last_seen_at, ended_at, closed_at, end_reason(`stopped`/`idle`/`deleted`/`failed`/`interrupted`), aggregated_at | `uq_usage_segments_open`(`(workspace_uid) WHERE ended_at IS NULL` 부분 유니크) → 열린 구간은 workspace당 하나. `ex_usage_segments_no_overlap`(gist 배타 제약, `btree_gist`) → 같은 workspace의 구간끼리 겹치지 않음. CHECK로 끝 3필드 함께·끝 ≥ 시작·값 목록. 단가는 `UNIT_PRICES`(원/시간) 스냅샷 |
| `daily_usage` | workspace_uid, usage_date, owner_id, workspace_name, usage_ms, price_ms | 기본 키 `(workspace_uid, usage_date)` → `ON CONFLICT` upsert. `(owner_id, usage_date)` 인덱스 → 유저·기간 조회. 금액 원본 `price_ms`(정수) |

workspace 목록·상태는 DB에 복제하지 않는다. 컬럼·인덱스 확정은 기능 SPEC·PLAN에서 하고, 달라지면 이 표를 고친다.

# 개요 — 멀티테넌트 실습 환경 플랫폼

모든 기능 문서(`docs/NNN-<feature-name>/`)의 상위 문서. 서비스 규칙은 `CLAUDE.md` "서비스 요구사항", 기능별 진행은 `docs/roadmap.md`.

## 1. 주제
유저가 콘솔에서 **JupyterLab 실습 환경**을 만들어 브라우저로 바로 접속하고, 쓴 만큼 **초 단위로 과금**되며, 한동안 안 쓰면 **자동으로 멈추는** 멀티테넌트 플랫폼.

| 영역 | 하는 것 |
|---|---|
| 실습 환경 | JupyterLab 노트북 템플릿, job별 접속 URL |
| 과금 | Ready부터 멈출 때까지 초 단위 적재 → 일 단위 멱등 집계 |
| 리소스 관리 | 유저별 네임스페이스·ResourceQuota, operator가 상태를 계속 맞춤 |
| GPU | 확장 리소스로 GPU 프리셋·쿼터·단가 흐름 검증 |
| 인증 | 가입·로그인·JWT, 노트북 토큰은 본인에게만 |
| 화면 | React·TypeScript 콘솔: 생성 → 준비 중 → 열기까지 한 화면 |
| 안정성 | 이벤트 유실·operator 재시작에도 결국 일치 |
| 비용 | 유휴 자동 중지로 낭비되는 과금·자원 회수 |

### 교체 가능하게 둔 것
이 프로젝트는 "멀티테넌트 실습 환경 플랫폼"이고, JupyterLab은 첫 번째 job 타입이며 배포 클라우드도 하나의 선택이다. 둘 다 바꿀 수 있게 설계를 유지한다.

| 교체 대상 | 지금 | 코드가 가정하는 것 | 바꿀 때 고칠 곳 |
|---|---|---|---|
| 배포 플랫폼 | 엘리스 클라우드 C-4(4코어, 8GB) VM 한 대 + k3s | VM 위 k3s만. 클라우드 회사 API는 쓰지 않는다 | 배포 절차(`docs/deploy.md`): VM, 방화벽, 공인 IP(접속 URL), 디스크, Quota 환경 변수 |
| 실습 환경(job 타입) | JupyterLab(`notebook`) | 계속 떠 있는 웹 환경 하나. Pod 하나(replicas 0/1), Ready가 되면 쓸 수 있음, 작업 파일은 PVC | `JobType`, 템플릿 모델, 매니페스트 생성 함수(이미지·포트·readiness 경로·작업 디렉터리), 접속 인증 방식(Jupyter는 토큰, code-server는 비밀번호 등), `JobService.create`의 타입 분기 |

- **Jupyter에 묶인 곳**: 노트북 토큰·접속 URL(`domain-job-notebook`), 유휴 판정에 쓰는 JupyterLab `/api/status`(Tier 2). 타입을 늘리면 타입별로 인증과 활동 측정 방법을 정한다.
- **operator·상태·과금은 타입을 모른다.** 저장된 매니페스트를 apply하고 Ready를 본다. 이 경계를 지키기 위해 operator에 타입 전용 분기를 넣지 않는다.
- **맞지 않는 워크로드**: 한 번 돌고 끝나는 배치 작업(상태에 `completed`가 없다), 여러 Pod가 함께 도는 환경. 필요하면 상태 모델부터 다시 정한다.

## 2. 핵심 결정
| 구분 | 결정 | 이유 |
|---|---|---|
| 제어 방식 | 선언형: API는 원하는 상태만 기록, operator가 클러스터를 맞춤 | 이벤트 유실·재시작에도 결국 일치. 부분 실패 롤백이 필요 없음 |
| 원하는 상태 저장소 | CRD가 아니라 MongoDB | API·과금·콘솔이 같은 데이터를 보고, 유저·과금 데이터와 함께 다룸. 대가: kubectl로 desired가 안 보임 |
| 프로세스 | API와 operator 분리, operator는 하나만 | 한쪽이 죽어도 다른 쪽은 동작 |
| 동기화 | Watch + 주기적 resync, 재연결 지수 백오프 | Watch만으로는 재연결 공백에 이벤트를 놓침 |
| 과금 기준 | Ready 시각부터 | 이미지 pull 지연·실패 시간을 과금하지 않음 |
| 과금 데이터 | 구간(segment) 문서 + 일 집계 유니크 upsert | 멱등. 구간 닫기와 집계가 다른 문서라 트랜잭션 의존이 낮음 |
| 금액 정밀도 | 단가는 정수(원/시간). 금액은 `Decimal`로 계산해 Decimal128로 저장하고, 저장·합산 단계에서는 반올림하지 않음. 표시할 때만 소수 둘째 자리 반올림(ROUND_HALF_UP) | float 오차가 없고, 일 집계를 다시 돌리거나 기간 합계를 내도 반올림 오차가 쌓이지 않음 |
| 중지 | replicas 0, 리소스 유지 | 재시작이 빠르고 중지 중엔 과금 없음 |
| 스토리지 과금 | 하지 않음. 컴퓨트(Ready 구간)만 과금하고, 중지 중 PVC 보관은 무료 | 과금 대상을 하나로 두어 구간·집계 모델을 단순하게 유지. 대가: 중지된 job이 디스크를 계속 차지해도 비용이 없음. 개수 제한(10개)과 프리셋의 고정 용량으로 총량을 묶음 |
| 인증 | API 안에 가입·로그인·JWT | 외부 인증 서비스 없이 최소 구현 |
| GPU | 실제 GPU 대신 확장 리소스(`example.com/gpu`) | 비용 없이 흐름 검증 |
| 개발 방식 | `/sdd-feat` (PRD → SPEC → PLAN → TASK → IMPLEMENT) | 기능 문서는 `docs/NNN-<feature-name>/` |

## 3. 구현 방침
기능 SPEC·PLAN에서 따로 고민하지 않고 따른다.

| 방침 | 기능 |
|---|---|
| 유저 ID·DNS-1035 이름·이미지 참조·env 이름 형식 규칙은 한 모듈(`models/k8s_names.py`)에만 | `domain-job` |
| 개수 제한은 슬롯 번호 유니크 인덱스, 이름 중복은 삭제 안 된 것만 부분 유니크 | `domain-job` |
| 템플릿 → 매니페스트는 순수 함수 모듈(`services/job_templates.py`). 타입 추가 시 enum·템플릿 모델·생성 함수를 함께 늘림 | `domain-job`, `domain-job-notebook` |
| 422 → 필드별 `ErrorEnum` 400 변환(`core/exception/validation_error.py`) | 첫 API |
| job 목록은 페이지 없이 전체(최대 10개)를 최신순으로, `status` 필터. 순서는 생성 시각, 같으면 ID. 응답은 객체로 감싸 나중에 페이지 필드를 더할 수 있게 | `api-job-list` |
| lifespan에서 인덱스 생성, 종료 시 연결 정리. API 프로세스는 클러스터 설정을 읽지 않음 | `domain-job`, `component-operator-reconcile` |

## 4. 기능 계획
`/sdd-feat` 단위 목록과 진행 상태는 `docs/roadmap.md`.

### Tier 1 — 핵심 (약 2주)
| # | 단계 | 기능 | 핵심 포인트 |
|---|---|---|---|
| 1 | 기반 | 가입·로그인(JWT), job 생성·목록·상세·삭제 API, notebook 템플릿 → 매니페스트, 개수 제한 | 개수 제한·이름 중복을 동시 요청에서도 지킴 |
| 2 | operator | reconcile(Watch + resync), 네임스페이스·Quota·NetworkPolicy 멱등 생성, soft delete된 job은 리소스를 모두 지운 뒤에만 정리 완료 | 이벤트 유실·재시작에도 결국 일치, 부분 삭제 없음 |
| 3 | lifecycle | 중지·시작: `desired_state`만 바꾸고 응답 | 리소스 유지로 빠른 재시작 |
| 4 | notebook | job별 URL(Traefik Ingress + sslip.io), 서버가 만든 노트북 토큰 | 토큰은 본인에게만 |
| 5 | metering | Ready에 구간 열기, 중지·삭제·실패에 닫기. 재시작 시 열린 구간 대조 | 단가는 구간 시작 시 스냅샷 |
| 6 | billing | 닫힌 구간을 UTC 날짜로 잘라 `daily_usage` upsert, 사용량 조회 API | 재실행해도 결과 같음, 자정 걸친 구간 분할 |
| 7 | console | 로그인 / 환경 목록 / 만들기 / 열기·중지·시작·삭제 / 사용량 차트 | 생성 → 준비 중 → "열기" 기다림을 화면으로(상태 폴링, 실패 사유) |
| 8 | 배포 | k3s(KT Cloud VM 또는 로컬) | |

### Tier 2 — 확장 (3주 차)
| # | 기능 | 목적 |
|---|---|---|
| 9 | 유휴 자동 중지: operator가 JupyterLab `/api/status`의 마지막 활동 시각을 확인, N분 무활동이면 `desired_state=stopped` | 비용 절감. 콘솔에 "N분 후 자동 중지" |
| 10 | 부하 측정: k3d에서 50~100개 동시 생성 → running까지 p50/p95, resync 1회 소요 시간 | 병목 확인 |
| 11 | GPU 모사: 확장 리소스 등록, `gpu` 프리셋, GPU Quota·단가 | GPU 과금 흐름 |
| 12 | 테스트·CI: reconcile 시나리오 pytest, 콘솔 Vitest, GitHub Actions + k3d | 회귀 방지 |
| 13 | 관측: operator 지표 `/metrics` | 운영 상태 확인 |

### Tier 3 — 여유 있을 때
- Quota·limits가 노드 cgroup(`cpu.max`, `memory.max`)으로 걸리는지 확인
- 선불 크레딧: 사용량만큼 차감, 0이면 자동 중지
- SSE 상태 갱신

### 하지 않는 것
실제 GPU, VM, 멀티 클러스터, 관리자 콘솔, 결제.

## 5. 아키텍처
```mermaid
flowchart LR
    U["React 콘솔"] -- "REST (JWT)" --> API["FastAPI<br/>auth·job·lifecycle·usage"]
    API -- "원하는 상태 기록" --> DB[("MongoDB<br/>users · jobs · usage_segments · daily_usage")]
    OP["operator<br/>reconcile · metering · idle"] <--> DB
    OP -- "apply · scale · delete" --> K8S["k3s<br/>user-{id} 네임스페이스 + Quota"]
    K8S -- "Watch" --> OP
    OP -- "/api/status (유휴 확인)" --> NB["JupyterLab Pod"]
    U -. "Ingress (job별 URL)" .-> NB
    CRON["일 과금 집계"] --> DB
```

- API와 operator는 같은 `models/`·`repository/`를 쓰고 엔트리포인트만 다르다(예: `backend/src/main.py`, `backend/src/operator_main.py`. 확정은 `component-operator-reconcile` PLAN).

### 데이터 모델 (MongoDB)
| 컬렉션 | 주요 필드 | 제약 |
|---|---|---|
| `users` | _id(유저 ID), email, password_hash, created_at | email 유니크 |
| `jobs` | owner_id, namespace, name, type, template(size), resources(매니페스트: PVC·Deployment·Service), slot, desired_state, status, reason, is_deleted, created_at, updated_at, deleted_at | (owner_id, name)·(owner_id, slot) 부분 유니크 |
| `usage_segments` | job_id, owner_id, size, unit_price, started_at, ended_at, end_reason(`stopped`/`idle`/`deleted`/`failed`) | job당 열린 구간 1개(부분 유니크) |
| `daily_usage` | owner_id, job_id, date, seconds, amount(Decimal128) | (owner_id, job_id, date) 유니크 |

필드·인덱스 확정은 기능 SPEC·PLAN에서 하고, 달라지면 이 표를 고친다.

## 6. 일정 (3주)
| 주차 | 할 일 | 끝나면 |
|---|---|---|
| 1주 | 1~4 | 노트북을 만들고 브라우저로 열 수 있음 |
| 2주 | 5~8 | 과금·콘솔까지 배포된 최소 완성본 |
| 3주 | 9~12 | 유휴 자동 중지, 측정 수치 |

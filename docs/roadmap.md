# 로드맵 — `/sdd-feat` 기능 순서

`docs/overview.md` 4장의 단계를 `/sdd-feat` 기능 하나씩으로 나눈 목록이다. 위에서부터 진행하고, 기능이 끝나면(PR 머지) 체크한다.

- 기능 하나 = `docs/NNN-<feature-name>/` 폴더 하나 = 브랜치 `feature/<feature-name>` 하나.
- 접두사 규칙(`sdd-feat`): HTTP API `api-`, 백그라운드 컴포넌트 `component-`, 도메인 모델만 `domain-`, 화면 `ui-`. 한 기능이 둘에 걸치면 나눈다.
- "시작 문장"은 `/sdd-feat` 뒤에 그대로 붙여 쓰는 PRD 초안 입력이다. 규칙은 `CLAUDE.md`에 있으므로 기능 고유의 내용만 적었다.
- 순서나 범위가 바뀌면 이 문서를 고친다.

## 0. 준비 (기능 아님)
- [x] `git init`, `.claude` 서브모듈 추가(`git submodule add https://github.com/SeonminKim1/ai-shared-dev-toolkit.git .claude`)
- [x] `/sdd-init-fastapi`를 `backend/`에 — SDD 방식 `sdd-feat`, DB MongoDB, 외부 시스템 Kubernetes. 루트·`backend/` `CLAUDE.md`는 이미 있으므로 **덮어쓰지 말고 `backend/CLAUDE.md`의 "고유 모듈"만 채우게** 한다. `README.md`는 루트에 하나만 둔다
- [ ] (선택) GitHub 저장소·Project 생성 후 `CLAUDE.md` 이슈 트래커 블록 채우기

## Tier 1

### 1 기반
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `domain-job` | job 도메인 모델·저장소·의존성 주입 구조. notebook 템플릿 → 매니페스트(Deployment + Service) 생성, 개수 제한·이름 중복을 동시 요청에서도 지킴, soft delete | 접속 URL·토큰은 4단계. 토큰이 없으면 Ready(과금 시작)여도 유저가 노트북에 들어갈 수 없으므로, 실제 유저에게 열기 전에 `domain-job-notebook`을 끝낸다 |
| [x] | `domain-user` | 유저 모델·저장소. 이메일·비밀번호 해시·네임스페이스 규칙에 맞는 user_id | user_id는 서버가 랜덤 생성, 로그인은 이메일(PRD에서 결정, `CLAUDE.md` 반영) |
| [x] | `api-auth` | 가입·로그인 API와 JWT 발급, 보호된 API가 쓰는 현재 유저 의존성. 인증 실패는 401 | JWT 비밀 키·만료는 환경 변수 |
| [x] | `api-job-create` | 유저가 템플릿 입력으로 job을 만든다. DB에만 기록하고 pending으로 바로 응답 | |
| [x] | `api-job-list` | 자기 job 목록. 페이지 없이 전체를 최신순, status 필터 | 한도가 10개라 cursor 페이지네이션은 뺐다(PRD). 응답은 객체로 감싼다 |
| [x] | `api-job-get` | 자기 job 상세. 남의 것·없음·삭제됨은 같은 404 | 노트북 토큰·URL 노출은 4단계에서 수정 |
| [x] | `api-job-delete` | 자기 job soft delete. 개수 한도에서 바로 빠지고 정리는 operator가 함 | |

### 2 전환 (MongoDB → PostgreSQL·CRD)
1단계는 MongoDB 기준으로 끝났다. 규칙과 응답 모양은 유지하고 저장소만 옮긴다. 옛 설계는 브랜치 `archive/mongodb-operator-design`에 있다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `domain-user` (수정) | 유저 저장소를 PostgreSQL(SQLAlchemy, Alembic)로 옮긴다. 이메일 유니크·ID 충돌 재시도 규칙은 그대로 | 통합 테스트도 PostgreSQL로. job이 남아 있어 MongoDB는 아직 유지 |
| [x] | `domain-workspace-crd` | `Tenant`·`Workspace` CRD와 k3d 설치 스크립트, API용 서비스 계정 RBAC, CR 모델과 쿠버네티스 래퍼, 템플릿 렌더러의 입력을 Workspace spec으로 | 개수 제한용 `count/workspaces.<group>` 동작을 k3d에서 확인 |
| [x] | `api-auth` (수정) | 가입한 유저의 `Tenant` CR을 만든다 | 가입 시 생성, 실패해도 가입은 성공, workspace 생성 때 보정(`CLAUDE.md`) |
| [x] | `component-operator-tenant` | kopf operator. `Tenant`를 보고 네임스페이스·ResourceQuota(CPU·메모리·스토리지·workspace 개수)·LimitRange·NetworkPolicy(Traefik과 operator에서 오는 트래픽만)를 멱등 생성하고, 모두 만든 뒤 `Ready` | operator 엔트리포인트·패키지 구조를 여기서 정한다. `archive/mongodb-operator-design`의 008 문서에서 실측한 NetworkPolicy 동작을 재사용 |
| [x] | `api-workspace` | job API(생성·목록·상세·삭제)를 `Workspace` CR 조작으로 옮기고 경로를 `/api/v1/workspaces`로. Quota 개수 초과·이름 중복·정리 중을 400으로. MongoDB 제거 | 선행: `component-operator-tenant`. 기존 `api-job-*` 테스트 시나리오를 옮긴다. Quota 개수 제한·정리 중 이름은 가짜 객체로 확인할 수 없어 k3d + tenant operator 통합 테스트로 |
| [x] | `component-operator-workspace` | `Workspace` reconcile: 렌더러로 만든 PVC·Deployment·Service를 server-side apply(ownerReferences), Ready를 보고 status 계산(상태 전이 규칙), desiredState=Stopped면 replicas 0, 객체별 daemon으로 재확인(`component-operator-tenant` 방식), finalizer로 삭제 | 실측 자료는 `archive/mongodb-operator-design`의 `docs/008-component-operator-reconcile/spec.md`(Quota 초과 신호, 실패 사유 코드). replicas 전 Quota 사전 확인은 하지 않는다(`docs/design-notes.md` 1.4) |

### 3 lifecycle
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `api-workspace-lifecycle` | 유저가 자기 workspace를 중지·시작한다. `spec.desiredState`만 바꾸고 바로 응답. 이미 그 상태면 멱등 성공 | replicas 0 처리는 `component-operator-workspace`에 포함 |

### 4 notebook
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `domain-workspace-notebook` | notebook workspace에 접속 URL(Traefik Ingress + sslip.io)과 operator가 만든 노트북 토큰(Secret) 추가 | 상세에 URL·토큰을 소유자에게만 노출하는 것은 `api-workspace` 수정으로 |

### 5~6 metering·billing
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `component-metering` | operator가 Ready 시각에 사용 구간을 열고 중지·삭제(finalizer)·실패 시각에 닫는다. 단가는 구간 시작 시 스냅샷. 재시작 후 주기적 재확인에서 열린 구간을 실제 상태와 대조 | 구간은 CR `uid`로 잇는다 |
| [ ] | `component-billing-daily` | 닫힌 구간을 UTC 날짜 경계로 잘라 daily_usage에 (유저, workspace, 날짜) 유니크 upsert. 재실행해도 결과가 같음 | 구동 방식(operator 안 주기 작업 / 별도 크론)은 PRD에서 결정 |
| [ ] | `api-usage` | 자기 사용량 조회. 일별 시간·금액, 이번 달 합계 | |

### 7 console
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `ui-login` | 가입·로그인 화면 | 콘솔 뼈대는 생성됨(`console/`) |
| [ ] | `ui-workspace-list` | 환경 목록(상태 배지), 열기·중지·시작·삭제. 상태 폴링, 실패 사유 표시 | |
| [ ] | `ui-workspace-create` | 노트북 만들기(크기 선택) → 준비 중 → "열기" 활성화 | |
| [ ] | `ui-usage` | 일별 시간·금액 차트, 이번 달 합계 | |

### 8 배포 (기능 아님)
- [ ] 엘리스 클라우드 C-4 VM + k3s 배포 절차를 `docs/deploy.md`에 정리
- [ ] README: 소개, 아키텍처 그림, 실행·배포 방법
- [ ] 시연 동영상(1~2분)을 README에 올린다: 생성 → 준비 중 → 열기, 중지·시작, 사용량 차트, operator 재시작 후 상태 일치. 상시 라이브 링크는 두지 않는다(비용, 공개 가입 악용)

## Tier 2
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `api-auth-rate-limit` | 로그인·가입 시도를 IP·이메일별로 제한해 해시 풀 고갈과 비밀번호 무차별 대입을 막는다 | 상시 공개 링크를 두지 않으므로 **공개할 때만** 필요(`docs/design-notes.md` 4.4). 429 등 상태 코드는 `CLAUDE.md` "에러 상태 코드"를 먼저 고친다 |
| [ ] | `component-idle-stop` | operator 타이머가 JupyterLab `/api/status`의 마지막 활동 시각을 확인해 N분 이상 활동이 없으면 desiredState=Stopped, 구간은 `idle`로 닫음 | 콘솔 "N분 후 자동 중지" 표시는 `ui-workspace-list` 수정 |
| [ ] | `domain-workspace-gpu-preset` | GPU 확장 리소스(`example.com/gpu`)를 쓰는 gpu 크기 프리셋, GPU Quota·단가 | |
| [ ] | `api-metrics` | operator 지표(reconcile 소요 시간·실패 수·대기 workspace 수) `/metrics` 노출 | operator 프로세스에서 노출하면 `component-` 접두사로 바꾼다 |
| [ ] | 부하 측정 (기능 아님) | k3d에서 50~100개 동시 생성 → Running까지 p50/p95, 개선 전후. 결과는 `docs/benchmark.md` | 측정값만 기록 |
| [ ] | 테스트·CI (기능 아님) | reconcile 시나리오 pytest, 콘솔 Vitest, GitHub Actions + k3d | |

## 결정됨
- **콘솔 위치**: 같은 저장소의 `console/` (모노레포). 스택 import는 하위 폴더 `CLAUDE.md`마다 하나씩 둔다(루트 `CLAUDE.md` "저장소 구성"). 기획서·로드맵·기능 문서는 루트 `docs/` 한 곳.
- **방향 전환(2026-12-16)**: 원하는 상태를 MongoDB에서 CRD로, DB를 PostgreSQL로, operator를 kopf로. 도메인 이름 job → workspace. 근거는 `docs/design-notes.md` 1.2.
- **배포**: 엘리스 클라우드 C-4(4코어, 8GB) VM 한 대 + k3s. 로컬은 k3d.

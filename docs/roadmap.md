# 로드맵 — `/sdd-feat` 기능 순서

`docs/overview.md` 4장의 단계를 `/sdd-feat` 기능 하나씩으로 나눈 목록이다. 위에서부터 진행하고, 기능이 끝나면(PR 머지) 체크한다.

## 현재 상태 (2026-12-24)
| 구분 | 완료 | 남음 |
|---|---|---|
| Tier 1 단계 | 1 기반, 2 전환, 3 lifecycle, 4 notebook, 5 metering, 6 billing, 7 console | 8 배포 |
| Tier 1 기능 | 25 / 25 (100%) | 배포 작업 2개(README 배포 설명, 시연 동영상) |
| 9 콘솔 개편 | `ui-design-system`, `ui-console-layout`, `ui-workspace-table`, `ui-workspace-detail`, `api-quota`, `ui-quota` | 없음 |
| 10 검증 자동화 | CI, `component-e2e-smoke`, `api-openapi-snapshot`, `ui-usage-layout`, `ui-auth-intro` | 없음 |
| Tier 2 | 0 / 5 | 전부 |

- **된 것**: 가입·로그인, workspace 생성·목록·상세·삭제·중지·시작 API, Tenant·Workspace operator(격리, 반영, 상태 계산, 중지, 삭제 정리), 노트북 접속 URL(Ingress)과 토큰(Secret), 상세 API로 URL·토큰을 받아 JupyterLab 열기, 사용 구간 저장 구조(`usage_segments` 테이블·저장소), operator의 사용 구간 기록(Ready 시각에 열고 중지·삭제·실패·Ready 잃음에 닫기, 고아 구간 훑기), operator의 일 집계(구간을 UTC 날짜로 잘라 `daily_usage`에 반영, 열린 구간은 잠정), 사용량 조회 API(월 단위 일별·workspace별·월 합계, 금액은 문자열), 콘솔 가입·로그인 화면(토큰 보관, 401 처리, 로그인 필요 라우트), 콘솔 workspace 목록(상태 폴링, 열기·중지·시작·삭제, 표·검색·상태 필터·요금 열·`⋯` 메뉴·이름 입력 삭제 모달·토스트), 콘솔 workspace 상세(상태·사양·접속 URL·토큰 복사·이번 달 금액), 콘솔 레이아웃(사이드바 메뉴·실행 현황·계정, 상단바 이번 달 금액, 브레드크럼·페이지 머리), 크기 프리셋 목록 API(사양·단가), 쿼터 조회 API(개수·CPU·메모리 한도와 사용량, ResourceQuota를 읽음), 콘솔 workspace 만들기(크기·가격을 보고 고르는 대화상자), 콘솔 사용량(월 단위 일별 금액 차트·합계·workspace별 합계, 차트는 지연 로딩), 콘솔 쿼터(사이드바 "N / 한도 Workspace"와 사용량 화면의 개수·CPU·메모리 카드, 달 이동은 그 아래 "월 사용량" 영역 머리), API 계약 스냅샷(`backend/openapi.json`)과 콘솔 예시 대조, 로그인·가입 화면의 서비스 소개 한 줄.
- **된 것(배포)**: 엘리스 클라우드 VM 한 대의 k3s에 설치(HTTPS, `docs/deploy.md`). 맥에서 `deploy/prod.sh release` 하나로 다시 배포한다. 배포 전에는 로컬 k3d에서 `npm run e2e`로 가입부터 삭제까지와 화면 겹침을 확인한다.
- **안 된 것**: VM에서 가입부터 노트북 열기까지 확인, README 배포 설명, 시연 동영상.
- **다음**: Tier 2 유휴 자동 중지(2026-12-24 재검토). 9 콘솔 개편은 VM에 배포해 직접 써 보는 확인이 남았다.
- 진행률은 Tier 1 기능 수로 센다. 1단계 기능은 2단계에서 다시 옮겼으므로 작업량 기준으로는 절반쯤이다. 기능이 끝날 때 이 표를 고친다.

## 규칙
- 기능 하나 = `docs/NNN-<feature-name>/` 폴더 하나 = 브랜치 `feature/<feature-name>` 하나.
- 접두사 규칙(`sdd-feat`): HTTP API `api-`, 백그라운드 컴포넌트 `component-`, 도메인 모델만 `domain-`, 화면 `ui-`. 한 기능이 둘에 걸치면 나눈다.
- 단계 번호는 `docs/overview.md` 4장과 같다. 단계를 나누거나 합치면 두 문서를 함께 고친다.
- "시작 문장"은 `/sdd-feat` 뒤에 그대로 붙여 쓰는 PRD 초안 입력이다. 규칙은 `CLAUDE.md`에 있으므로 기능 고유의 내용만 적었다. 끝난 단계는 "한 것" 한 줄로 줄인다.
- 순서나 범위가 바뀌면 이 문서를 고친다.

## 0. 준비 (기능 아님)
- [x] `git init`, `.claude` 서브모듈 추가(`git submodule add https://github.com/SeonminKim1/ai-shared-dev-toolkit.git .claude`)
- [x] `/sdd-init-fastapi`를 `backend/`에, `/sdd-init-react`를 `console/`에 — SDD 방식 `sdd-feat`, DB MongoDB, 외부 시스템 Kubernetes. 루트·`backend/` `CLAUDE.md`는 이미 있으므로 **덮어쓰지 말고 `backend/CLAUDE.md`의 "고유 모듈"만 채우게** 한다. `README.md`는 루트에 하나만 둔다
- [x] GitHub 저장소 생성(기능마다 PR)
- [ ] (선택) GitHub Project 생성 후 `CLAUDE.md` 이슈 트래커 블록 채우기. 안 쓰기로 하면 블록을 지운다

## Tier 1

### 1 기반 — 완료 (MongoDB)
| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | `domain-job` | job 모델·저장소, notebook 템플릿 → 매니페스트, 동시 요청에서도 개수 제한·이름 중복, soft delete |
| [x] | `domain-user` | 유저 모델·저장소. 이메일 로그인, 서버가 만드는 랜덤 유저 ID |
| [x] | `api-auth` | 가입·로그인, JWT 발급, 현재 유저 의존성 |
| [x] | `api-job-create` | 템플릿 입력으로 job 생성, pending으로 바로 응답 |
| [x] | `api-job-list` | 자기 job 전체를 최신순으로, status 필터. 페이지네이션 없음 |
| [x] | `api-job-get` | 자기 job 상세. 남의 것·없음·삭제됨은 같은 404 |
| [x] | `api-job-delete` | 자기 job soft delete |

### 2 전환 (MongoDB → PostgreSQL·CRD) — 완료
규칙과 응답 모양은 그대로 두고 저장소만 옮겼다. 옛 설계는 브랜치 `archive/mongodb-operator-design`, 근거는 `docs/design-notes.md` 1.2.

| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | `domain-user` (수정) | 유저 저장소를 PostgreSQL(SQLAlchemy, Alembic)로 |
| [x] | `domain-workspace-crd` | `Tenant`·`Workspace` CRD, k3d 설치 스크립트, API RBAC, CR 모델과 쿠버네티스 래퍼 |
| [x] | `api-auth` (수정) | 가입 때 `Tenant` CR 생성. 실패해도 가입은 성공, workspace 생성 때 보정 |
| [x] | `component-operator-tenant` | kopf operator. 네임스페이스·ResourceQuota·LimitRange·NetworkPolicy를 멱등 생성한 뒤 `Ready` |
| [x] | `api-workspace` | job API를 `Workspace` CR 조작(`/api/v1/workspaces`)으로 옮기고 MongoDB 제거 |
| [x] | `component-operator-workspace` | PVC·Deployment·Service server-side apply, 상태 계산, 중지(replicas 0), finalizer 삭제 |

### 3 lifecycle — 완료
| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | `api-workspace-lifecycle` | `POST /api/v1/workspaces/{name}/stop`·`/start`. `desiredState`만 바꾸고 200, 같은 값이면 쓰지 않음(멱등) |

### 4 notebook — 완료
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `domain-workspace-notebook` | notebook workspace에 접속 URL(Traefik Ingress + sslip.io)과 operator가 만든 노트북 토큰(Secret) 추가 | `status.url`(불투명 호스트), 토큰은 Secret에만. operator Secret 권한은 유저 네임스페이스 RoleBinding으로 |
| [x] | `api-workspace-access` | 모든 workspace 응답에 접속 URL, 상세에만 노트북 토큰(CR uid 소유 Secret, 읽기 실패는 500, `no-store`). API는 읽기 전용 `K8sSecretService`만 쓴다 | |

### 5 metering — 완료
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `domain-usage-segment` | PostgreSQL `usage_segments` 테이블·저장소·크기별 단가 상수. 열린 구간 하나(부분 유니크), 겹침 방지, 멱등 닫기, 끝 사유 `interrupted` 추가 | `component-metering`에서 나눔(저장 구조를 먼저 정한다) |
| [x] | `component-metering` | operator가 Ready 시각에 사용 구간을 열고 중지·삭제(finalizer)·실패 시각에 닫는다. 단가는 구간 시작 시 스냅샷. 재시작 후 주기적 재확인에서 열린 구간을 실제 상태와 대조 | 구간은 CR `uid`로 잇는다. 시작·끝 시각 기준과 operator 중복 실행은 `docs/design-notes.md` 11.3·11.4 |

### 6 billing — 완료
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `component-billing-daily` | 구간을 UTC 날짜 경계로 잘라 daily_usage에 (workspace, 날짜) 단위로 upsert. 열린 구간은 마지막 확인 시각까지 잠정. 재실행해도 결과가 같음 | operator 안 주기 태스크로 구동. 금액은 정수 원본 `price_ms`, 반영 여부는 `usage_segments.aggregated_at` |
| [x] | `api-usage` | 자기 사용량 조회. 일별 시간·금액, 이번 달 합계 | 월 선택(`month`, UTC), workspace별 합계(첫·마지막 날짜로 구분), 금액은 문자열 `Decimal`. 합계마다 한 번만 반올림 |

### 7 console — 완료
| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | `ui-login` | 가입·로그인, 토큰 보관, 401이면 원래 경로와 함께 로그인 화면, 로그인 필요 라우트 |
| [x] | `ui-workspace-list` | 목록과 상태 폴링(5초·30초), 열기·중지·시작·삭제, 실패 사유 |
| [x] | `api-workspace-sizes` | `GET /api/v1/workspace-sizes`: 크기별 사양과 시간당 단가, 기본 크기 |
| [x] | `ui-workspace-create` | 크기·가격을 보고 고르는 만들기 대화상자 |
| [x] | `ui-usage` | 월 단위 일별 금액 차트(지연 로딩), 합계, workspace별 합계 |

### 8 배포 (기능 아님)
- [x] 엘리스 클라우드 C-4 VM + k3s 배포 절차를 `docs/deploy.md`에 정리(로컬 k3d로 검증한 뒤 2026-12-23 VM에 설치, 인증서·HTTPS 확인). 실제 유저에게 열기 전에 TLS(HTTPS)를 붙이고 노트북 URL 설정 세 값을 정한다(`docs/013-domain-workspace-notebook/spec.md` "다른 기능에 넘기는 규칙")
- [x] API·operator 배포 매니페스트(`deploy/app/`, 이미지 `backend/Dockerfile`·`console/Dockerfile`). operator는 `replicas: 1`과 `strategy: Recreate`로 둘이 겹쳐 돌지 않게 한다(`docs/design-notes.md` 11.3)
- [ ] README: 소개, 실행·배포 방법. 아키텍처 그림(관점별 `docs/architecture/01-overview.svg`·`02-declarative-flow.svg`)은 반영됨. 구성이 바뀌면 `/arch-diagram`으로 다시 그린다
- [ ] 시연 동영상(1~2분)을 README에 올린다: 생성 → 준비 중 → 열기, 중지·시작, 사용량 차트, operator 재시작 후 상태 일치. 상시 라이브 링크는 두지 않는다(비용, 공개 가입 악용)

### 9 콘솔 개편 — 완료
배포한 콘솔의 화면마다 스타일이 다르고 화면 사이 흐름이 없어(2026-12-23), 클라우드 콘솔 관례에 시간당 요금·쿼터를 얹는 방향으로 바꿨다(`docs/ui-design.md`).

| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | `ui-design-system` | 디자인 값(색·간격·글꼴)과 Button·Badge·입력칸, 기존 화면 교체 |
| [x] | `ui-console-layout` | 사이드바(메뉴, 실행 현황, 계정), 상단바(이번 달 금액), 페이지 머리 |
| [x] | `ui-workspace-table` | 목록을 표로: 검색·상태 필터, 요금 열, `⋯` 메뉴, 이름 입력 삭제 모달, 토스트 |
| [x] | `ui-workspace-detail` | 상세 화면: 상태·사양, 접속 URL·토큰 복사, 이번 달 금액 |
| [x] | `api-quota` | `GET /api/v1/quota`: 개수·CPU·메모리의 사용량과 한도(ResourceQuota `status`) |
| [x] | `ui-quota` | 사이드바 "N / 한도 Workspace"와 사용량 화면의 쿼터 카드 |
| [x] | 디자인 리뷰 (기능 아님) | `frontend-design`·`web-design-guidelines`로 전체 화면 점검. 표 첫 열 겹침 버그와 작은 다듬기 4개를 고침(PR #42) |

### 10 검증 자동화
테스트 리뷰(2026-12-24)에서 나온 빈틈을 메운다. 테스트 2,400여 개가 사람이 기억할 때만 돌고, 표 겹침 버그는 테스트를 모두 통과한 채 남아 있었다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | CI (기능 아님) | GitHub Actions로 PR·main push마다 백엔드 lint·단위·통합(PostgreSQL 서비스), 콘솔 lint·format·typecheck·test·build | public 저장소라 무료. k3d 클러스터 테스트(약 6분)는 로컬에 남긴다 |
| [x] | `component-e2e-smoke` | `npm run e2e`: 로컬 k3d 앱 배포에서 가입부터 열기·중지·사용량·삭제까지(30초)와 360px·1280px 목록·상세 겹침 검사. 첫 실행에서 상세 제목 넘침 버그와 `install.sh local`이 새 이미지를 띄우지 않던 문제를 찾아 고침 | 배포 전 로컬에서 실행 |
| [x] | `api-openapi-snapshot` | `backend/openapi.json` 스냅샷(코드와 다르면 백엔드 테스트 실패)과, 콘솔 응답·요청 예시 16개를 스냅샷과 엄격하게 대조하는 `npm test`. 필드 이름 하나를 바꾸면 두 테스트가 차례로 실패함을 실측 | 처음 모을 때 `getMe` 예시의 시각 아닌 `created_at`을 바로잡음 |
| [x] | `ui-usage-layout` | 달에 따라 바뀌는 값을 "월 사용량" 영역으로 묶고 달 이동 줄을 그 머리로 옮겨 쿼터 카드와 나눴다. 영역 제목을 20px로 올려 페이지·영역·카드 제목 단계를 나눔 | 디자인 리뷰에서 미룸 |
| [x] | `ui-auth-intro` | 로그인·가입 카드의 브랜드 줄 아래에 서비스 소개 한 줄("브라우저에서 바로 여는 JupyterLab 실습 환경…실행 중인 시간만큼만 초 단위로 요금"). 과금 기준(Ready부터)에 맞춰 "실행한"이 아니라 "실행 중인"으로 씀 | 디자인 리뷰에서 미룸 |

## Tier 2
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `api-auth-rate-limit` | 로그인·가입 시도를 IP·이메일별로 제한해 해시 풀 고갈과 비밀번호 무차별 대입을 막는다 | 상시 공개 링크를 두지 않으므로 **공개할 때만** 필요(`docs/design-notes.md` 4.4). 429 등 상태 코드는 `CLAUDE.md` "에러 상태 코드"를 먼저 고친다 |
| [ ] | `component-idle-stop` | operator 타이머가 JupyterLab `/api/status`의 마지막 활동 시각을 확인해 N분 이상 활동이 없으면 desiredState=Stopped, 구간은 `idle`로 닫음 | 콘솔 "N분 후 자동 중지" 표시는 목록 표와 상세 화면 수정. operator가 `spec.desiredState`를 바꾸므로 유저의 시작 요청과 겹치는 경우를 PRD에서 정한다(`docs/design-notes.md` 5.7) |
| [ ] | `domain-workspace-gpu-preset` | GPU 확장 리소스(`example.com/gpu`)를 쓰는 gpu 크기 프리셋, GPU Quota·단가 | |
| [ ] | `api-metrics` | operator 지표(reconcile 소요 시간·실패 수·대기 workspace 수) `/metrics` 노출 | operator 프로세스에서 노출하면 `component-` 접두사로 바꾼다 |
| [ ] | 부하 측정 (기능 아님) | k3d에서 50~100개 동시 생성 → Running까지 p50/p95, 개선 전후. 결과는 `docs/benchmark.md` | 측정값만 기록. apiserver 지연을 넣었을 때 API 스레드 풀 포화(`docs/design-notes.md` 11.1)와 콘솔 폴링 부하(11.2)도 잰다 |

## 결정됨
- **콘솔 위치**: 같은 저장소의 `console/` (모노레포). 스택 import는 하위 폴더 `CLAUDE.md`마다 하나씩 둔다(루트 `CLAUDE.md` "저장소 구성"). 기획서·로드맵·기능 문서는 루트 `docs/` 한 곳.
- **방향 전환(2026-12-16)**: 원하는 상태를 MongoDB에서 CRD로, DB를 PostgreSQL로, operator를 kopf로. 도메인 이름 job → workspace. 근거는 `docs/design-notes.md` 1.2.
- **배포**: 엘리스 클라우드 C-4(4코어, 8GB) VM 한 대 + k3s. 로컬은 k3d.
- **단계 번호(2026-12-18)**: overview는 operator를 3단계로 따로 두어 9단계였고 roadmap은 8단계였다. roadmap 번호를 기준으로 통일했다(operator는 2단계 "전환"에 포함, metering·billing은 5·6단계로 나눔).

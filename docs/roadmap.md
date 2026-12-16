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

### 2 operator
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `component-operator-reconcile` | API와 별도 프로세스인 operator. Watch + 주기적 resync로 job과 클러스터를 비교해 server-side apply, 네임스페이스·ResourceQuota·LimitRange·NetworkPolicy(Traefik에서 오는 트래픽만 허용) 멱등 생성, Ready를 보고 status 갱신(상태 전이 규칙 정의), Watch 재연결 지수 백오프. desired_state=stopped면 replicas 0 | 가장 큰 기능. TASK에서 반나절~1일 단위로 잘게. 저장된 매니페스트는 `replicas: 1` 고정이라, 중지(replicas 0)를 apply와 어떻게 함께 다룰지 PLAN에서 정한다(`docs/001-domain-job/implement.md` 메모). 같은 이름의 옛 리소스가 남아 있으면 apply를 미루는 일도 여기서 한다 |
| [ ] | `component-operator-cleanup` | soft delete된 job의 구성 리소스를 모두 지운 뒤에만 정리 완료로 표시 | 같은 이름으로 다시 만든 job의 apply 미루기는 `component-operator-reconcile`로 옮김 |

### 3 lifecycle
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `api-job-lifecycle` | 유저가 자기 job을 중지·시작한다. desired_state만 바꾸고 바로 응답. 이미 그 상태면 멱등 성공 | operator 쪽 replicas 0 처리는 `component-operator-reconcile`에 포함 |

### 4 notebook
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `domain-job-notebook` | notebook job에 접속 URL(Traefik Ingress + sslip.io)과 서버가 만든 노트북 토큰 추가 | job 상세에 URL·토큰을 소유자에게만 노출하는 것은 `api-job-get` 수정으로 |

### 5~6 metering·billing
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `component-metering` | operator가 Ready 시각에 사용 구간을 열고 중지·삭제·실패 시각에 닫는다. 단가는 구간 시작 시 스냅샷. 재시작 시 resync에서 열린 구간을 실제 상태와 대조해 닫음 | |
| [ ] | `component-billing-daily` | 닫힌 구간을 UTC 날짜 경계로 잘라 daily_usage에 (유저, job, 날짜) 유니크 upsert. 재실행해도 결과가 같음 | 구동 방식(operator 안 주기 작업 / 별도 크론)은 PRD에서 결정 |
| [ ] | `api-usage` | 자기 사용량 조회. 일별 시간·금액, 이번 달 합계 | |

### 7 console
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `ui-login` | 가입·로그인 화면 | 콘솔 뼈대는 생성됨(`console/`) |
| [ ] | `ui-job-list` | 환경 목록(상태 배지), 열기·중지·시작·삭제. 상태 폴링, 실패 사유 표시 | |
| [ ] | `ui-job-create` | 노트북 만들기(크기 선택) → 준비 중 → "열기" 활성화 | |
| [ ] | `ui-usage` | 일별 시간·금액 차트, 이번 달 합계 | |

### 8 배포 (기능 아님)
- [ ] k3s(KT Cloud VM 또는 로컬) 배포 절차를 `docs/deploy.md`에 정리
- [ ] README: 소개, 아키텍처 그림, 실행·배포 방법
- [ ] 시연 동영상(1~2분)을 README에 올린다: 생성 → 준비 중 → 열기, 중지·시작, 사용량 차트, operator 재시작 후 상태 일치. 상시 라이브 링크는 두지 않는다(비용, 공개 가입 악용)

## Tier 2
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `api-auth-rate-limit` | 로그인·가입 시도를 IP·이메일별로 제한해 해시 풀 고갈과 비밀번호 무차별 대입을 막는다 | **외부 공개 전 필수**(`docs/design-notes.md` 4.4). 429 등 상태 코드는 `CLAUDE.md` "에러 상태 코드"를 먼저 고친다 |
| [ ] | `component-idle-stop` | operator가 JupyterLab `/api/status`의 마지막 활동 시각을 주기적으로 확인해 N분 이상 활동이 없으면 desired_state=stopped, 구간은 `idle`로 닫음 | 콘솔 "N분 후 자동 중지" 표시는 `ui-job-list` 수정 |
| [ ] | `domain-job-gpu-preset` | GPU 확장 리소스(`example.com/gpu`)를 쓰는 gpu 크기 프리셋, GPU Quota·단가 | |
| [ ] | `api-metrics` | operator 지표(reconcile 소요 시간·실패 수·대기 job 수) `/metrics` 노출 | operator 프로세스에서 노출하면 `component-` 접두사로 바꾼다 |
| [ ] | 부하 측정 (기능 아님) | k3d에서 50~100개 동시 생성 → running까지 p50/p95, resync 1회 소요 시간, 개선 전후. 결과는 `docs/benchmark.md` | 측정값만 기록 |
| [ ] | 테스트·CI (기능 아님) | reconcile 시나리오 pytest, 콘솔 Vitest, GitHub Actions + k3d | |

## 결정됨
- **콘솔 위치**: 같은 저장소의 `console/` (모노레포). 스택 import는 하위 폴더 `CLAUDE.md`마다 하나씩 둔다(루트 `CLAUDE.md` "저장소 구성"). 기획서·로드맵·기능 문서는 루트 `docs/` 한 곳.

## 확인 필요
- **API·operator 엔트리포인트**: 같은 저장소 안 두 프로세스로 가정(`docs/overview.md` 5장). `component-operator-reconcile` PLAN에서 확정한다.

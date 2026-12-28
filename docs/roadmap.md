# 로드맵 — `/sdd-feat` 기능 순서

`docs/overview.md` 4장의 단계를 `/sdd-feat` 기능 하나씩으로 나눈 목록이다. 위에서부터 진행하고, 기능이 끝나면(PR 머지) 체크한다.

- **목표와 범위**: `docs/overview.md` 1장(주제, 범위 원칙)과 4장(기능 계획, 하지 않는 것)에 있다.
- **성공 기준**: 배포한 VM에서 새로 가입한 유저가 workspace를 만들어 JupyterLab을 열고, 중지한 뒤 쓴 시간만큼의 금액을 사용량 화면에서 본다.

## 현재 상태 (2026-12-27)
| 마일스톤 | 상태 | 남은 것 |
|---|---|---|
| Tier 1 (1 기반 ~ 8 배포) | 완료 | 없음 |
| 9 콘솔 개편 | 완료 | 없음 |
| 10 검증 자동화 | 완료 | 없음 |
| Tier 2 (유휴 자동 중지 등) | 완료 | 없음 |
| 콘솔 다듬기 | 완료 | 없음 |
| 콘솔 디자인 다듬기 | 완료 | 없음 |
| 공개 준비 | 완료 | 없음 |
| 콘솔 밀도 개편 | 완료 | 없음 |

- **배포**: 엘리스 클라우드 VM 한 대의 k3s에 HTTPS로 설치했다(`docs/deploy.md`).
  - 맥에서 `deploy/prod.sh release` 하나로 다시 배포한다.
  - 배포 전에는 로컬 k3d에서 `npm run e2e`로 가입부터 삭제까지와 화면 겹침을 확인한다.
  - 2026-12-25 `68afa4a`(콘솔 다듬기)를 올려 마일스톤 확인을 했다.
  - 2026-12-27 `2db02b5`(공개 준비 전부)를 올려 마일스톤 확인을 했다. 체험 계정에 시연용 workspace 4개와 지난 사용 기록(11~12월)을 넣어 두었다.
  - 2026-12-27 `a82339f`(새로 고침 표시 글자 고정)를 올리고, 그 화면으로 시연 영상을 찍었다.
- **완료**: 2026-12-27 모든 마일스톤을 마치고 링크를 공개했다(README에 운영 주소). 서버는 비용 때문에 켜 둔 동안만 열린다(`docs/deploy.md` "VM 끄고 켜기").

## 규칙
- 기능 하나 = `docs/NNN-<feature-name>/` 폴더 하나 = 브랜치 `feature/<feature-name>` 하나.
- 접두사 규칙(`sdd-feat`): HTTP API `api-`, 백그라운드 컴포넌트 `component-`, 도메인 모델만 `domain-`, 화면 `ui-`. 한 기능이 둘에 걸치면 나눈다.
- 단계 번호는 `docs/overview.md` 4장과 같다. 단계를 나누거나 합치면 두 문서를 함께 고친다.
- "시작 문장"은 `/sdd-feat` 뒤에 그대로 붙여 쓰는 PRD 초안 입력이다. 규칙은 `CLAUDE.md`에 있으므로 기능 고유의 내용만 적었다. 끝난 단계는 "한 것" 한 줄로 줄인다.
- 순서나 범위가 바뀌면 이 문서를 고친다.
- 마일스톤마다 마지막에 "마일스톤 확인"을 둔다. 가짜 없이 실제 화면·API·DB로 "끝나면"을 해 보고 체크한다.
  - 이 규칙은 2026-12-25 "콘솔 다듬기"부터 적용한다. 그 전에 끝난 마일스톤(Tier 1 ~ Tier 2)에는 소급하지 않는다. 그 마일스톤은 기능별 확인과 VM 배포 확인(`docs/deploy.md`)으로 대신했다.

## 0. 준비 (기능 아님)
- [x] `git init`, `.claude` 서브모듈 추가(`git submodule add https://github.com/SeonminKim1/ai-shared-dev-toolkit.git .claude`)
- [x] `/sdd-init-fastapi`를 `backend/`에, `/sdd-init-react`를 `console/`에 — SDD 방식 `sdd-feat`, DB MongoDB, 외부 시스템 Kubernetes. 루트·`backend/` `CLAUDE.md`는 이미 있으므로 **덮어쓰지 말고 `backend/CLAUDE.md`의 "고유 모듈"만 채우게** 한다. `README.md`는 루트에 하나만 둔다
- [x] GitHub 저장소 생성(기능마다 PR)
- [x] (선택) GitHub Project: 쓰지 않기로 해 `CLAUDE.md`의 이슈 트래커 블록을 지웠다(2026-12-24). 필요해지면 `.claude/skills/sdd-feat/tracker-github.md` 기준으로 다시 붙인다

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
| [x] | `component-billing-daily` | 구간을 UTC 날짜 경계로 잘라(047에서 한국 날짜로 바꿈) daily_usage에 (workspace, 날짜) 단위로 upsert. 열린 구간은 마지막 확인 시각까지 잠정. 재실행해도 결과가 같음 | operator 안 주기 태스크로 구동. 금액은 정수 원본 `price_ms`, 반영 여부는 `usage_segments.aggregated_at` |
| [x] | `api-usage` | 자기 사용량 조회. 일별 시간·금액, 이번 달 합계 | 월 선택(`month`, UTC → 047에서 한국 시간), workspace별 합계(첫·마지막 날짜로 구분), 금액은 문자열 `Decimal`. 합계마다 한 번만 반올림 |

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
- [x] README: 소개, 배포 구조(`deploy/prod.sh release`, `docs/deploy.md` 링크). 실행 방법은 `docs/getting-started.md`. 아키텍처 그림(관점별 `docs/architecture/01-overview.svg`·`02-declarative-flow.svg`)은 반영됨. 구성이 바뀌면 `/arch-diagram`으로 다시 그린다
- [x] 시연 동영상(1~2분)을 README에 올린다(2026-12-27, 운영 VM에서 녹화, 1.2배속): 체험하기 → 생성 → 준비 중 → 열기, 중지, 사용량 차트·요금, 삭제. operator 재시작 후 상태 일치는 운영 VM에서 일부러 재시작하지 않으려고 빼고 클러스터 테스트로 대신한다(README "테스트 및 검증"). 링크는 "공개 준비" 마일스톤 뒤에 열었다(서버를 켜 둔 동안만, 비용)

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

| ✔ | feature-name | 한 것 |
|---|---|---|
| [x] | CI (기능 아님) | PR·main push마다 백엔드·콘솔 lint·테스트·build(GitHub Actions). k3d 클러스터 테스트는 로컬 |
| [x] | `component-e2e-smoke` | `npm run e2e`: 로컬 k3d에서 가입부터 삭제까지의 흐름과 360·1280px 겹침 검사 |
| [x] | `api-openapi-snapshot` | `backend/openapi.json` 스냅샷과 콘솔 요청·응답 예시 대조 |
| [x] | `ui-usage-layout` | 사용량 화면의 달 이동을 "월 사용량" 영역 머리로 옮겨 쿼터와 나눔 |
| [x] | `ui-auth-intro` | 로그인·가입 카드에 서비스 소개 한 줄 |

## Tier 2
| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | E2E 배포 직후 실패 막기 (기능 아님) | 한 것: 옛 Pod 종료 뒤 1~4초 동안 Traefik이 그 Pod로 보내던 것이 원인. API·콘솔에 `preStop` 10초 대기 | `docs/design-notes.md` 25.4 |
| [x] | API 스레드 풀 포화 실측 (기능 아님) | 한 것: 풀 8에 동시 생성 20개가 5~8초(혼자 3초). 넘친 요청만이 아니라 모두 늦어지고 이벤트 루프는 막히지 않음 | `docs/design-notes.md` 11.1, `backend/scripts/measure_k8s_thread_pool.py` |
| [x] | `component-idle-stop` | 한 것: 반영 끝에 JupyterLab `last_activity`와 busy 커널로 판정해 30분 동안 활동이 없으면 resourceVersion 조건 patch로 desiredState=Stopped, 구간은 `idle`로 닫음 | `docs/design-notes.md` 35, `docs/034-component-idle-stop/spec.md` |
| [x] | `api-workspace-idle-reason` | 한 것: 모든 workspace 응답에 `stop_reason`(`idle`·`user`·null). `Workspace.idle_stopped`로 정하고 정리 중이면 null. 남은 시간은 내보내지 않기로 함 | `docs/design-notes.md` 35.5, `docs/035-api-workspace-idle-reason/spec.md` |
| [x] | `ui-workspace-idle-reason` | 한 것: 목록 표 이름 아래·상세 머리 아래에 "오래 쓰지 않아 자동으로 중지했어요." `stop_reason`이 `idle`이고 표시 상태가 중지됨·중지 중일 때만 | `docs/design-notes.md` 35.6, `docs/036-ui-workspace-idle-reason/spec.md` |

## 콘솔 다듬기
VM에서 목록 화면을 써 보니(2026-12-25) 계정 줄이 잘리고, 넓은 화면에서 왼쪽이 비고, 실패 사유가 행을 길게 만들고, 왜 실행할 수 없는지 알기 어려웠다.
끝나면: 넓은 화면에서도 목록이 꽉 차 보이고, 지금 어떤 크기를 몇 개 더 실행할 수 있는지 화면에서 바로 안다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `ui-console-polish` | 한 것: 상단바 계정 메뉴, 본문 최대 1280px, 크기 태그, "JupyterLab 열기 ↗" | `docs/design-notes.md` 36 |
| [x] | `ui-workspace-status-hint` | 한 것: 상태 칸의 짧은 사유와 ⓘ 풍선 | `docs/design-notes.md` 37 |
| [x] | `ui-workspace-capacity-guide` | 한 것: 표 아래 "알아 두기" 카드(크기별 실행 여유, 요금 규칙) | `docs/design-notes.md` 38 |
| [x] | `ui-workspace-list-tools` | 한 것: 열 머리 정렬, 크기 필터, 조건 지우기, 행이 움직이면 메뉴 닫기 | `docs/design-notes.md` 39 |

- [x] **마일스톤 확인**(2026-12-25): VM에 `68afa4a`를 올려 성공 기준과 목록 화면을 해 봤다. 써 보며 나온 디자인 의견은 아래 "콘솔 디자인 다듬기"로 옮겼다.

## 콘솔 디자인 다듬기
콘솔 다듬기를 VM에서 써 보니(2026-12-25) 상태 배지 폭과 색(중지됨이 회색), 동작 버튼 정렬이 들쭉날쭉하고, 요금 열이 크기를 되풀이할 뿐이며, 몇몇 문구("알아 두기", "지금 시점 기준 · 달을 바꿔도 같아요")가 뜻을 전하지 못했다.
끝나면: 목록에서 글을 읽지 않고도 색과 기호로 상태·크기를 알아보고, workspace마다 이번 달에 쓴 금액과 시간을 본다.

- **합의 시안**: `docs/mockups/v6.html`(목업 v6, 번호 1~12). 시작 문장의 번호는 이 시안의 번호다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `ui-workspace-table-look` | 한 것: 상태 배지 같은 폭·새 색(진행 중 파랑, 중지됨 노랑), 사유는 배지 아래 줄, 이름 앞 Jupyter 로고, "↗ 열기"·"▶ 시작" 고정 폭, 만든 시각 "N분 전" | `docs/design-notes.md` 40 |
| [x] | `ui-workspace-month-usage-column` | 한 것: 요금 열을 "{M}월 사용"(이번 달 금액·사용 시간, 금액 정렬)으로,<br>크기 칸은 단계 막대·이름·사양으로.<br>상단바와 같은 사용량 응답을 5분마다 다시 부른다(숨은 탭 제외) | `docs/design-notes.md` 41 |
| [x] | `ui-console-frame-polish` | 한 것: 상단바 제품 이름을 목록 링크로, "12월 사용"을 작은 라벨·큰 금액·세로선으로,<br>사이드바 아래를 흰 요약 카드("Workspace 3 / 10"·막대·실행 줄)로,<br>로그인·가입 소개를 자동 중지 문장으로("30분"은 적지 않음) | `docs/design-notes.md` 42 |
| [x] | `ui-console-copy-polish` | 한 것: 목록 카드를 "실행 여유와 요금"으로, 1개 이상인 개수와 규칙 낱말 셋만 파란 굵은 글씨로,<br>만들기 요금 안내를 머리 + 세 줄 목록으로,<br>사용량 쿼터 영역을 "지금 실행 중인 자원"(보조 문장 삭제, 아래 점선)으로,<br>달 이동 버튼 셋을 ‹ 달 › ↻ 아이콘으로(불러오는 동안 ↻ 회전) | `docs/design-notes.md` 43 |

- [x] **마일스톤 확인**(2026-12-27): VM에서 위 "끝나면"과 성공 기준을 처음부터 끝까지 해 봤다. Safari·Chrome에서 토큰 복사도 확인했다(`docs/027-ui-workspace-detail/implement.md`의 남은 확인).

## 공개 준비
링크를 며칠 공개하려면 가입 없이 바로 써 볼 길과 시도 제한이 있어야 한다. 콘솔 디자인 다듬기를 써 보니(2026-12-26) 시각이 UTC라 하루 경계가 한국과 어긋나고, 표 열 폭·정렬이 들쭉날쭉하며, 한도 초과가 언제 풀리는지 알 수 없고, 목록 아래 카드에 요금과 쿼터가 섞여 있었다.
끝나면: 방문자가 "체험하기" 한 번으로 들어와 workspace 하나를 만들어 보고, 모든 시각·날짜를 한국 시간으로 보며, 목록에서 다음 새로 고침과 회복 규칙을 알고, 요금은 요금 페이지에서 본다.

- 기능 수를 줄이려고 한 PR에 묶는다. API와 화면을 함께 바꾸는 PR은 기능 문서를 접두사대로 나눈다(`CLAUDE.md` "저장소 구성"). 브랜치는 첫 기능 이름으로 하나만 쓴다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `api-auth-trial-and-rate-limit`<br>+ `ui-login-trial` | 로그인·가입 시도를 IP·이메일별로 제한한다(해시 풀 고갈, 무차별 대입).<br>체험 계정은 **하나를 모두가 함께 쓴다**. 로그인 화면의 "체험하기"는 비밀번호 없이 그 계정으로 로그인하고, 이 계정은 workspace를 **1개만** 만들 수 있다(쿼터의 나머지는 일반 계정과 같다).<br>자동 삭제·초기화는 하지 않는다(며칠만 연다) | 429는 `CLAUDE.md` "에러 상태 코드"를, 체험 계정의 개수 한도는 "모든 유저가 같다"는 쿼터 규칙을 먼저 고친다. 공용 계정이라 방문자끼리 workspace·토큰이 보이는 것은 받아들인다(유저 결정) |
| [x] | `domain-usage-kst-day`<br>+ `ui-kst-display` | 일 집계와 월 경계를 한국 날짜(Asia/Seoul)로 바꾸고, 화면의 시각·날짜를 모두 한국 시간으로 보인다. 화면에 UTC 언급은 남기지 않는다.<br>저장 시각은 그대로 UTC다. 배포 뒤 operator가 기존 일 집계를 한국 날짜로 다시 만든다(멱등) | `CLAUDE.md` "과금"·"시각"을 먼저 고친다. `docs/design-notes.md` 47, 48 |
| [x] | `ui-workspace-list-and-pricing` | 목록 표: 글자 열은 왼쪽, 금액은 오른쪽, 상태·동작은 가운데. 열 폭을 고정하고 긴 이름은 말줄임 + 툴팁. 실패 사유는 i 대신 점선 밑줄 툴팁.<br>다음 새로 고침까지 남은 시간을 진행 막대로 보이고(5초·30초), 한도 초과 사유에 "operator가 1분마다 다시 확인해, 자리가 나면 자동으로 시작" 안내.<br>목록 아래 카드를 필터 위 한 줄 안내 띠(자동 중지·실행 한도·파일 유지)로 바꾸고, 크기별 요금은 사이드바의 새 "요금" 페이지로.<br>사이드바 "실행 현황"을 사용량 "지금 실행 중인 자원"과 같은 항목(Workspace·동시 실행 CPU·메모리 작은 막대 + 실행 중 개수·시간당 요금)으로.<br>만든 시각에 호버·초점을 두면 바로 뜨는 툴팁으로 정확한 날짜·시각(지금은 늦게 뜨는 브라우저 기본 `title`) | 회복을 이벤트로 바로 깨우는 것은 하지 않는다(주기적 재확인만, 유저 결정). 막대는 콘솔의 새로 고침 주기이고 operator 주기가 아니다. 크기 단계 막대는 그대로 둔다(유저 결정). 사이드바 쿼터는 레이아웃이 이미 부르는 쿼터(목록 지문이 바뀌거나 30초마다)를 그대로 쓴다 |
| [x] | `ui-list-and-toast-polish`<br>+ `component-tenant-quota-double` | VM에서 써 보니(2026-12-27) 나온 것: 토스트의 줄바꿈과 모양을 다듬고(제목 줄 + 설명 줄), 목록 이름 열을 지금의 절반 폭으로 고정하고, 목록 위 안내를 세 줄로 나눠 중요한 말을 강조한다.<br>유저당 동시 실행 한도 기본값을 두 배(CPU 4, 메모리 8Gi)로 올려 더 많이 켤 수 있게 하고, 체험 계정의 개수 한도도 일반 유저와 같게(10개) 한다 | 한도가 노드(노트북 몫 약 3코어·5GiB)보다 커져 한 유저가 노드를 다 쓸 수 있다. 노드는 넘치지 않고 나머지는 자리 없음으로 보인다(크기 프리셋 절반 안은 고르지 않음) |

- [x] **마일스톤 확인**(2026-12-27): VM에 `2db02b5`를 올려 "끝나면"과 성공 기준을 해 봤다. 휴대폰 LTE에서 IP별 시도 제한이 따로 잡히는 것, 두 브라우저에서 동시에 "체험하기"로 들어가 같은 목록(미리 만든 시연용 workspace)이 보이는 것을 확인했다.

## 콘솔 밀도 개편
공개 뒤 다시 보니(2026-12-28) 화면이 성기다. 1440×900 목록에 6행 정도만 보이고, 컨트롤 높이가 네 단계로 섞이며, 한 행에 강조색이 다섯 가지다. "크기"라는 말도 프리셋이라는 뜻을 전하지 못한다.
끝나면: 1440×900 목록에 workspace 10개가 한 화면에 보이고, 1280px에서 표가 가로로 스크롤되지 않으며, 상세·사용량 화면도 같은 밀도다.

- **합의 시안**: `docs/mockups/console-density.html`(목록·상세·사용량 탭).

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [x] | `ui-console-density-list` | 공통 크기(상단바 48, 버튼 32·28, 입력 32, 표 행 44, 제목 20)를 줄이고, "크기"를 "인스턴스 유형"(단계 막대 태그)으로 바꾼다.<br>목록 열을 이름 · 상태 · 인스턴스 유형 · CPU · 메모리 · 만든 시각(실제 날짜) · 동작으로 나누고 "{M}월 사용" 열을 뺀다. 상태 사유는 ⓘ, 모든 ⓘ는 마우스를 올리면 열린다 | 목록의 월 사용 열을 빼는 것과 ⓘ hover는 유저 결정(v5 "표 요금 열", 038 "마우스 올리기로 열지 않음"을 뒤집는다) |
| [x] | `ui-console-density-pages` | 상세: 배치는 그대로 두고 카드 여백을 줄이며, 접속 카드를 쓰는 법 한 줄 + URL·토큰 값 칸과 복사 버튼(복사 직후 "✓ 복사됨", 성공 토스트 없음)으로.<br>사용량: 쿼터 카드를 낮추고(한도에 닿은 카드만 노랑), 월 합계를 차트 카드 머리로, 합계 표에 그 달 금액 비중 막대 | 상세 배치를 바꾸는 안은 유저가 거절했다 |
| [ ] | `ui-console-width-color` | 목록·사용량 표의 값 열을 비율 폭으로 바꿔 가운데 빈칸을 없앤다(동작 열 150px, 비중 막대가 칸을 채움).<br>인스턴스 유형 막대를 남색으로 되돌리고, 한도에 닿은 쿼터를 갈색 대신 테라코타로 | 시안 B(본문 폭 묶기)는 유저가 고르지 않았다 |

## 기능이 아닌 일
- [x] 콘솔 다듬기를 VM에 반영했다(`68afa4a`, 2026-12-25).
- [x] 콘솔 디자인 다듬기와 공개 준비를 VM에 반영했다(`2db02b5`, 2026-12-27).
- [x] 시연 동영상을 찍어 README에 올렸다(2026-12-27, 8단계).

## 나중에
Tier 2 재검토(2026-12-24)에서 미뤘다. 필요해지면 Tier 2로 다시 옮긴다.

| ✔ | feature-name | 시작 문장 | 비고 |
|---|---|---|---|
| [ ] | `domain-workspace-gpu-preset` | GPU 확장 리소스(`example.com/gpu`)를 쓰는 gpu 크기 프리셋, GPU Quota·단가 | 로컬·VM에 GPU가 없어 실제로 확인하기 어렵다 |
| [ ] | `api-metrics` | operator 지표(reconcile 소요 시간·실패 수·대기 workspace 수) `/metrics` 노출 | 지표를 볼 모니터링 스택이 없다. operator 프로세스에서 노출하면 `component-` 접두사로 바꾼다 |
| [ ] | 부하 측정 (기능 아님) | k3d에서 50~100개 동시 생성 → Running까지 p50/p95, 개선 전후. 결과는 `docs/benchmark.md` | 노트북 Pod 기동 시간은 설계가 아니라 노드 용량·이미지 받기가 정하고, 유저 수십 명을 만들어야 해 준비가 크다. 스레드 풀 포화(11.1)는 Tier 2의 작은 실측으로 대신한다 |

## 결정됨
- **콘솔 위치**: 같은 저장소의 `console/` (모노레포). 스택 import는 하위 폴더 `CLAUDE.md`마다 하나씩 둔다(루트 `CLAUDE.md` "저장소 구성"). 기획서·로드맵·기능 문서는 루트 `docs/` 한 곳.
- **방향 전환(2026-12-16)**: 원하는 상태를 MongoDB에서 CRD로, DB를 PostgreSQL로, operator를 kopf로. 도메인 이름 job → workspace. 근거는 `docs/design-notes.md` 1.2.
- **배포**: 엘리스 클라우드 C-4(4코어, 8GB) VM 한 대 + k3s. 로컬은 k3d.
- **Tier 2 재검토(2026-12-24)**: 10을 마치고 Tier 2를 E2E 안정화·API 스레드 풀 포화 실측·유휴 자동 중지 셋으로 줄였다. 로그인 시도 제한(상시 공개 링크 없음), GPU 프리셋(확인할 GPU 없음), operator 지표(볼 곳 없음), 부하 측정(노드 용량을 재게 됨, 11.1만 작게 실측)은 "나중에"로 옮겼다.
- **콘솔 다듬기(2026-12-25)**: VM에서 써 본 불편 9가지를 기능 넷으로 묶었다. 일괄(bulk) 동작은 하지 않는다(하나씩 다룬다, 유저 결정). 페이지네이션도 하지 않는다(유저당 10개).
- **콘솔 디자인 다듬기(2026-12-25)**: 콘솔 다듬기 마일스톤 확인에서 나온 디자인 의견을 목업 v6으로 합의하고 기능 넷으로 나눴다. 요금 열은 단가 대신 이번 달 금액과 사용 시간을 보인다(단가는 크기를 되풀이할 뿐이다). "이번 실행 경과"는 목록 응답에 사용 구간 시작 시각이 없어 하지 않았다.
- **공개 준비(2026-12-26)**: 링크를 며칠 열기로 하고, 미뤄 둔 로그인 시도 제한을 "나중에"에서 꺼냈다. 체험 계정은 방문자마다 만들지 않고 공용 하나로, 개수 한도 1로 비용을 막는다(개발 비용을 낮춘다). 개수 한도 1은 051에서 일반 유저와 같은 10으로 바꿨다(시연용 workspace를 미리 두고 방문자가 만들어 볼 자리도 남긴다). 시각은 한국 시간으로 통일한다. 한도 초과 회복은 이벤트로 깨우지 않고 60초 재확인에 맡긴다. 기능을 PR 셋으로 묶었다.
- **단계 번호(2026-12-18)**: overview는 operator를 3단계로 따로 두어 9단계였고 roadmap은 8단계였다. roadmap 번호를 기준으로 통일했다(operator는 2단계 "전환"에 포함, metering·billing은 5·6단계로 나눔).

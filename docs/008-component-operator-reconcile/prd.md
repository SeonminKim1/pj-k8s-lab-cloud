# PRD: component-operator-reconcile

## 배경과 목적
API는 job을 MongoDB에만 기록한다. 지금은 클러스터에 아무것도 생기지 않아 모든 job이 `pending`에 머문다. 이 기능은 API와 별도 프로세스인 operator를 만들어, 삭제되지 않은 job을 클러스터에 반영하고 관찰한 상태를 `status`로 돌려준다. 이후 기능(정리, lifecycle, 과금, 유휴 중지)은 모두 이 operator 위에 붙는다.

## 대상
- 콘솔 유저: job을 만들면 `pending → running`으로 바뀌는 것을 보고, 실패하면 `reason`으로 이유를 본다.
- 이후 기능: `component-operator-cleanup`, `api-job-lifecycle`, `component-metering`이 이 operator의 반영 흐름과 상태 전이를 쓴다.

## 하는 일

### 1. 유저 네임스페이스 준비
- job을 반영하기 전에 소유자의 네임스페이스와 그 안의 ResourceQuota·LimitRange·NetworkPolicy를 만든다. 이미 있으면 같은 내용으로 맞춘다(멱등).

### 2. job 반영
- 삭제되지 않은 job의 저장된 매니페스트를 순서대로 server-side apply한다.
- `desired_state=stopped`면 Deployment를 replicas 0으로 반영한다. PVC·Service는 그대로 둔다.

### 3. 상태 관찰
- 클러스터의 실제 상태(Pod Ready 여부, 실패 신호)와 `desired_state`로 `status`·`reason`을 정해 바뀐 경우에만 기록한다.

### 4. 변경 감지와 재점검
- **DB 쪽**: 짧은 주기로 최근에 바뀐 job만 읽는다(폴링).
- **클러스터 쪽**: operator가 만든 리소스를 Watch해 바뀐 job만 다시 맞춘다. Watch가 끊기면 지수 백오프로 다시 연결한다.
- **resync**: 주기적으로 삭제되지 않은 job 전체를 다시 맞춘다. 앞의 두 감지가 놓친 변경은 여기서 메운다.

## 규칙
`CLAUDE.md`의 "operator 패턴", "멀티테넌시·제한", "핵심 도메인 — job"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.

### 상태 전이
- **`status`는 매번 관찰 결과로 다시 계산한다.** 이전 값을 보고 다음 값을 고르지 않는다. 그래서 operator가 재시작하거나 이벤트를 놓쳐도 다음 점검에서 맞는 값이 된다.

| `desired_state` | 관찰 결과 | `status` |
|---|---|---|
| 상관없음 | 클러스터가 매니페스트를 거절함 | `failed` + `reason` |
| `stopped` | 그 밖 (Pod가 종료 중이어도) | `stopped` |
| `running` | Pod가 Ready | `running` |
| `running` | Pod 실패 신호 | `failed` + `reason` |
| `running` | 아직 Ready 아님(생성·시작 중, Ready를 잃음, 같은 이름의 옛 리소스 때문에 apply를 미룸) | `pending` |

- **위 행부터 먼저 맞는 것을 고른다.** 매니페스트 거절은 `desired_state`와 상관없이 `failed`다. Pod 실패 신호는 Ready Pod가 없을 때만 본다. Ready Pod가 있으면 유저가 쓸 수 있기 때문이다.
- **`stopped`는 replicas 0이 반영됐다는 뜻이다.** Pod가 종료 중이어도 Service에서 빠져 노트북을 쓸 수 없으므로 종료를 기다리지 않는다.
- **`reason`은 `failed`일 때만 쓰고, 다른 상태가 되면 비운다.** apply를 미루는 `pending`에도 쓰지 않는다.
- **Pod 실패 신호**: 이미지를 받지 못함, 컨테이너가 반복해서 죽음, Quota 초과 등으로 Pod를 만들 수 없음, 배치되지 못한 채 일정 시간이 지남. 구체적인 판정과 시간은 SPEC에서 정한다.
- **`reason`은 고정 코드**다. 쿠버네티스 메시지는 응답에 싣지 않는다. 코드 목록은 SPEC에 있다.
- **`failed`는 종단 상태가 아니고, 일시적 오류는 상태를 바꾸지 않는다.** 서비스 전체 규칙이라 `CLAUDE.md`로 옮긴다(아래 "`CLAUDE.md`에 반영할 것").

### 쓰기 범위
- operator는 job 문서에 `status`·`reason`만 필드 단위로 갱신한다. 문서를 통째로 바꾸지 않는다(`api-job-delete` spec "다른 기능에 넘기는 규칙").
- operator는 `updated_at`을 바꾸지 않는다. 바꾸면 폴링이 operator 자신의 쓰기를 다시 읽는다. 그래서 `updated_at`은 "API가 마지막으로 바꾼 시각"이 된다.
- 삭제된 job(`is_deleted=true`)은 반영하지도, 상태를 바꾸지도 않는다. 정리는 `component-operator-cleanup`이 한다.

### 같은 이름의 옛 리소스
- 리소스 이름은 job 이름이다. 같은 이름으로 다시 만든 job을 apply하면 지워진 job의 리소스를 가로챈다.
- 그래서 같은 이름의 리소스가 다른 `job-id` 라벨을 달고 있으면 apply하지 않는다. 옛 리소스가 정리되면 다음 점검에서 반영된다.
- 로드맵에는 `component-operator-cleanup`에 있던 내용이다. 반영을 맡는 이 기능에 두어야 옛 리소스를 덮어쓰지 않으므로 여기로 옮겼다(로드맵 반영).

### 유저당 한도
- 값(추정): CPU 4, 메모리 8Gi, 스토리지 요청 합계 200Gi, PVC 10개. 크기 프리셋 기준 large 2개 또는 small 8개를 함께 띄울 수 있다.
- 스토리지·PVC 한도에는 중지된 job과 정리 전인 삭제 job의 PVC도 들어간다. 삭제 직후 만든 job이 이 한도에 걸리면 `failed`(한도 초과)이고, 정리가 끝나면 회복한다.

### 프로세스
- operator는 API와 별도 엔트리포인트로 실행하고 하나만 띄운다. 스택 파일의 "컴포넌트 구동 위치"(FastAPI lifespan)는 따르지 않는다(`CLAUDE.md` "operator 패턴"이 우선한다).
- API 프로세스는 계속 클러스터 설정을 읽지 않는다.

### `CLAUDE.md`에 반영할 것
여러 기능(콘솔, 과금, API)이 지켜야 하는 규칙이라 `CLAUDE.md` 요구사항으로 옮겼다(2026-12-16).

| 절 | 바꾸는 내용 |
|---|---|
| 핵심 도메인 — job "상태" | 전이에 `running → pending`(Ready를 잃음), `stopped → pending`(다시 시작), `failed → 다른 상태`(원인이 사라짐)를 더한다. `status`는 관찰 결과로 다시 계산하고, `failed`는 종단 상태가 아니다. 클러스터 연결 끊김·5xx 같은 일시적 오류는 상태를 바꾸지 않는다 |
| 멀티테넌시·제한 | ResourceQuota는 유저당 동시 실행 한도이고 넘는 job은 `failed`(한도 초과)다. NetworkPolicy는 들어오는 트래픽만 제한하고 나가는 트래픽은 막지 않는다 |
| operator 패턴 | API는 job을 바꿀 때마다 `updated_at`을 갱신한다(operator의 변경 감지 기준). operator는 `updated_at`을 바꾸지 않는다 |

## 완료 기준
**실제 클러스터(로컬 k3s 또는 minikube)**에서 다음을 확인한다.
- job을 만들면 네임스페이스와 Quota·LimitRange·NetworkPolicy가 생기고 job이 `running`이 된다.
- `desired_state`를 `stopped`로 바꾸면(DB 직접 수정) Pod가 사라지고 `stopped`, 다시 `running`으로 바꾸면 `pending`을 거쳐 `running`이 된다. PVC는 유지된다.
- 한도를 넘게 띄우면 넘는 job이 `failed`(한도 초과)이고, 다른 job을 중지하면 `running`으로 회복한다.
- 같은 이름의 옛 리소스(다른 `job-id`)가 남아 있으면 새 job은 apply되지 않고 `pending`이다.
- operator를 멈춘 사이 DB와 클러스터를 바꾼 뒤 다시 띄우면 resync로 상태가 맞는다.
- running인 job의 Pod를 지우면 `pending`을 거쳐 다시 `running`이 된다.
- 다른 유저 네임스페이스의 Pod에서 노트북 Service로 접속할 수 없다(NetworkPolicy를 지키는 CNI에서). Traefik에서 오는 트래픽이 허용되는지는 Ingress가 생기는 `domain-job-notebook`에서 확인한다.

**단위 테스트**로 상태 계산(표의 모든 행), 실패 신호 판정, 일시적 오류가 상태를 바꾸지 않음, 재연결 백오프를 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 삭제된 job의 리소스 삭제, 정리 완료 표시 | `component-operator-cleanup` |
| 유저가 중지·시작하는 API | `api-job-lifecycle` |
| 사용 구간 열고 닫기 | `component-metering` |
| Ingress·접속 URL·노트북 토큰 | `domain-job-notebook` |
| 유휴 자동 중지 | Tier 2 |
| 리더 선출(operator 여러 개 실행) | 필요해질 때. 배포에서 하나만 띄운다 |
| 네임스페이스 삭제(유저 탈퇴) | 탈퇴 기능이 없다 |
| operator 지표(`/metrics`) | Tier 2 관측 |

## 관련 문서
- `CLAUDE.md` 서비스 요구사항 "operator 패턴", "멀티테넌시·제한", "핵심 도메인 — job"
- `docs/overview.md` 2장 "핵심 결정"(동기화, 중지), 3장 "구현 방침"(API는 클러스터 설정을 읽지 않음)
- `docs/001-domain-job/spec.md` "다른 기능에 넘기는 규칙"(apply 순서, replicas 0), `implement.md` 메모(replicas 1 고정)
- `docs/007-api-job-delete/spec.md` "다른 기능에 넘기는 규칙"(필드 단위 갱신)

## 확인 필요
- **실패 판정 시간**: "배치되지 못한 채 일정 시간"의 값은 SPEC에서 정한다(SPEC: 기본 300초, 환경 변수).
- **Ready를 잃은 동안의 과금**: `running → pending`이 생긴다. 과금 기준이 "실제로 쓸 수 있었던 시간"이므로 이때 구간을 닫을지는 `component-metering`이 정한다.

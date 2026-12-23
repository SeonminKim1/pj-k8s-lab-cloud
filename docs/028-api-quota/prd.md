# PRD: api-quota

## 배경과 목적
유저는 workspace를 10개까지 만들 수 있고, 동시에 실행할 수 있는 CPU·메모리에도 한도가 있다(`CLAUDE.md` "멀티테넌시·제한"). 지금은 한도에 걸려야 생성 실패(400)나 `Failed`(`quota_exceeded`)로 처음 알게 된다. 콘솔은 한도를 모르므로 사이드바의 "N / 10"과 쿼터 진행 바를 그리지 못한다(`docs/025-ui-console-layout/spec.md` "다른 기능에 넘기는 규칙").

이 기능은 유저 자신의 한도와 지금 사용량을 돌려주는 API를 연다. 실행 한도는 operator 환경 변수로 정해지므로, API가 값을 따로 두면 어긋난다. 그래서 실제로 생성·실행을 거절하는 ResourceQuota 객체의 값을 그대로 읽는다.

## 대상
- 유저: 만들기·시작 전에 남은 개수와 실행 여유를 본다.
- 이후 기능: `ui-quota`가 사이드바 "N / 10"과 사용량 화면의 진행 바를 그린다.

## 하는 일
로그인한 유저가 부르면 자기 쿼터 세 항목의 한도와 사용량을 돌려준다.

| 항목 | 한도 | 사용량 |
|---|---|---|
| workspace 개수 | 개수 Quota(`count/workspaces.k8slab.io`) | 정리 중인 것을 포함한 개수 |
| CPU | 실행 Quota의 `requests.cpu` | Quota가 센 Pod 요청 합(끝나지 않은 Pod 모두, Ready 전 포함) |
| 메모리 | 실행 Quota의 `requests.memory` | Quota가 센 Pod 요청 합 |

- 디스크 용량과 PVC 개수 한도는 돌려주지 않는다(유저 결정: 실행 한도를 이해하는 데 필요한 최소만).
- SPEC에서 정할 것: 값의 단위(정수 기본 단위인지), `Tenant`가 준비 전이라 Quota가 없을 때의 응답, 기존 유저 네임스페이스에 새 RoleBinding이 아직 없어 조회가 거절될 때의 응답.

## 규칙
`CLAUDE.md` "API 경로", "에러 상태 코드", "멀티테넌시·제한"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **값은 ResourceQuota의 `status`에서 읽는다**: 한도는 `status.hard`, 사용량은 `status.used`다. API는 한도 값을 따로 갖지 않는다(유저 결정). 사용량은 쿠버네티스 Quota 컨트롤러가 세는 값이라 생성·삭제 직후 잠깐 늦을 수 있다.
- **API 권한이 하나 는다**: `CLAUDE.md` "권한 분리"(이 기능에서 고침). RoleBinding은 operator가 만드므로 operator의 `Tenant` 반영도 바뀐다. 기존 ClusterRole에 더할지 새로 둘지는 SPEC에서 정한다.
- **자기 것만 본다**: 네임스페이스는 JWT의 유저 ID로만 정한다. 다른 유저를 고르는 입력은 없다.

## 완료 기준
- 로그인한 유저가 API로 workspace 개수·CPU·메모리의 한도와 사용량을 받고, 값이 그 유저 네임스페이스의 ResourceQuota `status`와 같다(k3d 클러스터 테스트로 확인).
- operator의 CPU·메모리 한도 환경 변수를 바꾸면 API 코드 수정 없이 응답 한도가 바뀐다(클러스터 테스트). 개수 한도 10은 코드 상수(`MAX_WORKSPACES_PER_USER`)다.
- API 서비스 계정이 다른 유저 네임스페이스나 시스템 네임스페이스의 ResourceQuota를 읽지 못하고, 자기 네임스페이스에서도 `list`·`watch`·쓰기가 거절된다(가장한 클러스터 테스트).

## 범위 제외
| 다루지 않는 것 | 다루는 곳 |
|---|---|
| 사이드바 "N / 10", 사용량 화면 진행 바 | `ui-quota` |
| 디스크 용량·PVC 개수 한도 | 하지 않음(유저 결정) |
| 유저별로 다른 한도(플랜), 한도 상향 요청 | 하지 않음. 한도는 모든 유저가 같다(`CLAUDE.md`) |
| 한도에 가까울 때 알림 | 하지 않음 |
| GPU 한도 | `domain-workspace-gpu-preset`(Tier 2) |

## 관련 문서
- `CLAUDE.md` "멀티테넌시·제한" 권한 분리, 개수 제한
- `docs/009-component-operator-tenant/spec.md` 유저 네임스페이스 리소스(Quota 두 개, RoleBinding)
- `docs/025-ui-console-layout/spec.md` "다른 기능에 넘기는 규칙"의 `ui-quota`
- `docs/roadmap.md` 9 콘솔 개편

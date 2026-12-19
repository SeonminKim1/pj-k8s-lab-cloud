# PRD: component-metering

## 배경과 목적
workspace가 떠도 사용 시간을 기록하는 곳이 없다. 그래서 과금(`component-billing-daily`, `api-usage`)을 시작할 수 없다. `CLAUDE.md` "과금"은 요청 시각이 아니라 **실제로 쓸 수 있었던 시간**을 기준으로 한다. 이 시간을 아는 것은 Pod의 Ready를 관찰하는 operator뿐이다.

이 기능은 workspace operator의 반영 흐름에 사용 구간 기록을 더한다. Ready가 되면 구간을 열고, 쓸 수 없게 되면 닫는다. 저장 구조와 정합성 규칙(열린 구간 하나, 겹침 방지, 멱등 닫기)은 `domain-usage-segment`가 만든다. 이 기능은 언제, 어떤 시각으로 열고 닫는지를 정한다. 이를 위해 operator가 처음으로 DB에 붙는다.

## 대상
- 이후 기능: `component-billing-daily`가 닫힌 구간을 집계한다. `component-idle-stop`은 구간을 `idle`로 닫는다.
- 유저: 직접 보는 화면은 없다. 사용량은 `api-usage`·`ui-usage`에서 본다.

## 하는 일

### 구간 열기
- 반영에서 workspace가 `Running`이고 열린 구간이 없으면 연다.
- 시작 시각은 Pod `Ready` 조건의 전환 시각(`lastTransitionTime`)이다. 관찰 시각보다 최대 한 주기(60초) 이르고, 실제로 쓸 수 있게 된 시각이다. Ready Pod가 여럿이면(롤아웃 중) 가장 이른 것을 쓴다. 예전 시각이라 이전 구간과 겹치면 저장소가 마지막 끝 시각으로 당겨 올린다(`domain-usage-segment`).
- 단가·크기는 열 때 스냅샷한다.

### 구간 닫기
| 계기 | 끝 사유 | 끝 시각 |
|---|---|---|
| 중지(`desiredState=Stopped`) | `stopped` | replicas 0 반영이 성공한 시각(operator 시계) |
| 삭제(finalizer) | `deleted` | CR의 `deletionTimestamp`. 정리를 다시 해도 값이 같고, operator가 꺼져 있었어도 정확하다 |
| `Failed`가 됨 | `failed` | Pod가 Ready를 잃었으면 그 전환 시각. Ready Pod가 남아 있으면(apply 거절, `tenant_not_found`) 관찰 시각. Pod가 없으면 마지막 확인 시각 |
| Ready를 잃음(`Running → Pending`) | `interrupted` | Ready가 False로 바뀐 전환 시각. Pod가 없으면 마지막 확인 시각 |
| 유휴 자동 중지 | `idle` | `component-idle-stop`이 정한다 |

- **마지막 확인 시각**: 열린 구간에 "마지막으로 Ready를 본 시각"을 반영마다 갱신한다. 끝 시각을 모르면 이 시각으로 닫는다.
- **`Failed`면 Ready Pod가 있어도 닫는다**: `CLAUDE.md` "과금"의 "실패 시각에 닫는다"를 따른다. 유저에게 유리한 쪽이다. 회복하면 새 구간을 연다.

### CR이 사라진 구간 닫기
- 객체별 반영은 CR이 있어야 돈다. CR 없이 열린 구간이 남는 경우가 있다. 예: operator가 꺼져 있던 동안 finalizer를 손으로 떼고 지움.
- operator가 시작할 때와 주기적으로 열린 구간 전체를 훑는다. uid에 맞는 CR이 없으면 마지막 확인 시각으로 `interrupted` 닫는다. 이 작업은 이 기능 범위다.

## 규칙
`CLAUDE.md` "과금", "operator 패턴", "시각"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **유저에게 불리한 오차를 만들지 않는다**: 시작은 실제 Ready 시각이고, 모르는 끝은 마지막 확인 시각이다. 단, Ready 전환 시각은 초 단위로 잘려 실제보다 최대 1초 이르다. 1초 미만의 더 청구는 받아들인다.
- **과금 기록 실패가 클러스터 반영을 막지 않는다**: DB가 실패해도 하위 리소스 반영과 status 쓰기는 계속하고, 구간은 다음 반영에서 다시 맞춘다.
- **삭제는 구간을 닫은 뒤에 finalizer를 뗀다**: 떼고 나면 닫을 계기가 주기적 훑기뿐이다. 대가로 DB 장애 중에는 삭제가 끝나지 않아 CR이 남고, 같은 이름을 다시 쓸 수 없다.
- **operator가 DB에 붙는다**: API와 같은 `DATABASE_URL`을 쓴다. DB 유저 권한 분리는 배포에서 다시 본다.

## 완료 기준
- k3d 클러스터 테스트(operator 실행 + 테스트 DB)로 다음을 확인한다.
  - `running`이 되면 열린 구간이 하나 생기고, 시작 시각이 Pod Ready 전환 시각이다.
  - 중지하면 `stopped`로 닫히고, 다시 시작하면 새 구간이 열린다.
  - 삭제하면 `deleted`로 닫힌 뒤 CR이 사라진다.
  - operator를 끈 사이 Pod를 지우고 다시 켜면, 옛 구간은 마지막 확인 시각으로 `interrupted` 닫히고, Deployment가 새로 띄운 Pod의 Ready 시각으로 새 구간이 열린다.
  - Quota 초과 등으로 `Failed`가 되면 `failed`로 닫힌다.
  - CR이 없는 열린 구간은 operator 시작 때 닫힌다.
- 단위 테스트로, DB가 실패해도 하위 리소스 반영과 status 쓰기가 이어지고 삭제는 finalizer를 떼지 않음을 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 테이블, 저장소, 단가 상수, 정합성 제약 | `domain-usage-segment` |
| 날짜별 집계, 금액 계산 | `component-billing-daily` |
| 사용량 조회 API·화면 | `api-usage`, `ui-usage` |
| 유휴 감지와 자동 중지 | `component-idle-stop` |
| DB 유저 권한 분리 | 배포 |

## 다른 기능에 넘기는 규칙(초안)
| 기능 | 지켜야 할 것 |
|---|---|
| `component-idle-stop` | 먼저 `idle`로 닫고 `desiredState`를 바꾸면 그 사이 옛 spec으로 돌던 반영이 구간을 다시 열 수 있다. 중지 사유를 `desiredState`와 같은 patch에 남겨 metering이 `Stopped`를 닫을 때 쓰게 하는 방법을 idle-stop에서 정한다(`docs/016-component-metering/spec.md`) |

## 관련 문서
- `docs/015-domain-usage-segment/prd.md`
- `docs/design-notes.md` 11.3(operator 중복 실행), 11.4(시작·끝 시각)
- `docs/011-component-operator-workspace/spec.md` 상태 표, 삭제 흐름, 다른 기능에 넘기는 규칙

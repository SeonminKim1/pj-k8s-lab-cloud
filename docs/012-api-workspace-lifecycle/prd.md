# PRD: api-workspace-lifecycle

## 배경과 목적
operator는 `spec.desiredState`에 맞춰 workspace를 중지(replicas 0)하고 다시 띄운다(`component-operator-workspace`). 그런데 유저가 `desiredState`를 바꿀 API가 없다. 지금은 만든 workspace를 지우는 것 말고는 멈출 방법이 없어, 안 쓰는 동안에도 자원을 잡고 과금 대상이 된다.

이 기능은 유저가 자기 workspace를 중지·시작하는 API를 더한다. API는 `desiredState`만 바꾸고 바로 응답하며, 반영은 operator가 한다.

## 대상
- 유저: 콘솔(이후 `ui-workspace-*`)이나 API로 자기 workspace를 멈추고 다시 띄운다.
- 이후 기능: `component-idle-stop`(유휴 자동 중지)이 같은 `desiredState` 변경을 쓴다.

## 하는 일
| 동작 | 하는 일 |
|---|---|
| 중지 | `desiredState`를 `Stopped`로 바꾸고 바로 응답한다. operator가 Pod를 내리고 `stopped`로 바꾼다. 디스크(PVC)와 설정은 남는다 |
| 시작 | `desiredState`를 `Running`으로 바꾸고 바로 응답한다. operator가 Pod를 띄우고 Ready가 되면 `running`으로 바꾼다 |

- 응답은 바뀐 workspace다. 반영 전이라 `desired_state`만 바뀌고 `status`는 아직 이전 값일 수 있다. 콘솔은 두 값이 다른 동안을 "중지 중"·"시작 중"으로 보여 줄 수 있다.
- 이미 그 상태면 아무것도 바꾸지 않고 성공한다(멱등). 기준은 관찰된 `status`가 아니라 `desired_state`다.

## 규칙
`CLAUDE.md` "핵심 도메인 — workspace"(상태·전이), "에러 상태 코드", "operator 패턴"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **`Failed`도 중지·시작할 수 있다**: `Failed`는 종단 상태가 아니다. 중지하면 자원을 풀고 `stopped`가 된다. 이미 `desired_state=running`인 `Failed`를 시작하면 멱등 성공이고 operator가 계속 회복을 시도한다.
- **시작은 `Tenant` 준비를 확인하지 않는다**: 개수 한도는 생성에서 이미 지켰고, 시작에서 막을 것은 동시 실행 한도뿐인데 이것은 operator가 `failed`(`quota_exceeded`)로 보여 준다. `Tenant`가 `Ready`가 아니면 operator가 반영을 미루고 그동안 상태가 그대로 보인다.
- **정리 중·없음·남의 것·잘못된 이름은 상세와 같은 404**다(`api-workspace` 넘김 규칙: 먼저 조회해 정리 중이면 404로 끝낸다).
- 과금 구간은 이 API가 아니라 operator의 상태 전이로 열고 닫는다(`CLAUDE.md` "과금"). 중지 요청 시각이 아니라 실제로 Ready를 잃은 시각이 기준이다.

## 완료 기준
- 유저가 `running` workspace를 중지하면 바로 `desired_state=stopped`가 응답되고, 몇 초 안에 상태가 `stopped`가 되며 Pod가 없다. PVC는 남는다.
- 다시 시작하면 `running`으로 돌아오고, 중지 전에 노트북 디스크에 쓴 파일이 남아 있다(PVC 유지 확인).
- 같은 요청을 반복해도 성공하고 CR의 `generation`이 오르지 않는다.
- 정리 중·없음·남의 것·잘못된 이름은 같은 404다.
- 위 흐름은 k3d + operator에 붙는 클러스터 테스트로 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 하위 리소스 반영(replicas 0/1), `status` 계산 | `component-operator-workspace`(완료) |
| 사용 구간 열기·닫기 | `component-metering` |
| 유휴 자동 중지 | `component-idle-stop` |
| 크기 프리셋 등 다른 spec 변경 | 하지 않음(필요해지면 별도 기능) |
| 재시작(중지 후 시작을 한 번에) | 하지 않음. 콘솔이 두 번 부른다 |

## 관련 문서
- `docs/010-api-workspace/spec.md` "다른 기능에 넘기는 규칙"(먼저 조회, 경로 이름 규칙)
- `docs/011-component-operator-workspace/spec.md` "다른 기능에 넘기는 규칙"(반영 시간, `observedGeneration`, 같은 값이면 generation이 오르지 않음), "중지 예외"
- `WorkspaceRepository.set_desired_state`(`domain-workspace-crd`에서 이미 만듦)

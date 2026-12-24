# PRD: api-workspace-idle-reason

## 배경과 목적
operator는 30분 동안 쓰지 않은 workspace를 자동으로 멈춘다(`component-idle-stop`). 그런데 API 응답에는 멈춘 이유가 없다. 유저는 자기가 멈추지 않은 workspace가 `stopped`로 보여도 왜인지 알 수 없다.

이 기능은 workspace 응답에 멈춘 이유를 싣는다. 콘솔이 "유휴로 자동 중지됨"을 보여 주는 근거가 된다.

## 대상
- 유저: 목록·상세에서 workspace가 자동으로 멈췄는지 본다.
- 이후 기능: `ui-workspace-idle-reason`이 이 값으로 목록 표·상세 화면에 표시한다.

## 하는 일
workspace 응답(목록·상세·생성·중지·시작 공통)에 `stop_reason`을 더한다.

| 원하는 상태 | 유휴 자동 중지 표시 | `stop_reason` |
|---|---|---|
| `running` | 상관없음 | null |
| `stopped` | 지금 generation과 같음 | `idle` |
| `stopped` | 없거나 다름 | `user` |

- 판단은 034가 정한 `Workspace.idle_stopped`(desiredState `Stopped`이고 annotation `k8slab.io/idle-stopped-generation` = generation) 하나를 쓴다. 과금 끝 사유와 같은 기준이다.
- 실제 상태(`status`)와 상관없이 원하는 상태로 정한다. 멈추는 중(`running`인데 원하는 상태가 `stopped`)에도 이유가 보인다.
- 정리 중(`deleting`)이면 null이다(삭제가 시작되면 generation이 올라 유휴 표시와 어긋난다).

## 규칙
`CLAUDE.md` "핵심 도메인 — workspace"(desiredState, 유휴 자동 중지 annotation), "에러 상태 코드"를 따른다. `docs/034-component-idle-stop/spec.md` "다른 기능에 넘기는 규칙"도 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **기존 `reason`과 나눈다**: `reason`은 `failed`의 사유 코드 전용으로 그대로 둔다. 멈춘 이유는 다른 필드다.
- **유휴 중지 직후 유저가 중지를 다시 눌러도 `idle`로 남는다**: 이미 `Stopped`라 값이 바뀌지 않아 generation이 오르지 않는다. 과금 결과(`idle`)와 같다(034 "대가").

## 완료 기준
- 유휴로 자동 중지된 workspace의 목록·상세 응답에 `stop_reason: "idle"`이 보인다.
- 유저가 중지한 workspace는 `user`, 실행을 원하는 workspace는 null이다.
- 유휴로 멈춘 뒤 다시 시작하면 null, 그 뒤 유저가 중지하면 `user`가 된다.
- OpenAPI 스냅샷과 콘솔 예시 대조 테스트가 새 필드로 통과한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 콘솔 표시 | `ui-workspace-idle-reason` |
| 남은 시간("N분 뒤 자동 중지") | 하지 않음(유저 결정). 필요해지면 별도 기능. operator가 마지막 활동 시각을 status에 써야 하고, 화면에 띄운 탭은 늘 활동이라 의미가 적다 |
| 유휴 판정·자동 중지 | `component-idle-stop`(완료) |

## 관련 문서
- `docs/034-component-idle-stop/spec.md` "중지 사유와 metering", "다른 기능에 넘기는 규칙"
- `docs/010-api-workspace/spec.md`, `docs/012-api-workspace-lifecycle/spec.md` 응답 모양
- `docs/031-api-openapi-snapshot/spec.md` 스냅샷·콘솔 예시 갱신

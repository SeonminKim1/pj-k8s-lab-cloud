# SPEC: api-workspace-idle-reason

workspace 응답에 멈춘 이유(`stop_reason`)를 더한다. 새 경로·요청 필드·에러는 없다. 경로, 이름 규칙, 404 규칙, 검사 순서, 공통 에러는 `docs/010-api-workspace/spec.md`·`docs/012-api-workspace-lifecycle/spec.md`를 그대로 따른다.

## 응답 변경

### `WorkspaceResponse`에 `stop_reason` 추가
목록·생성·중지·시작·상세가 함께 쓰는 응답이다(상세 `WorkspaceDetailResponse`는 이것을 상속한다).

| 필드 | 타입 | 설명 |
|---|---|---|
| `stop_reason` | `"idle"` · `"user"` 또는 null | 멈춘 이유. 원하는 상태가 `running`이면 null |

### 값 계산
위에서부터 처음 맞는 것을 쓴다. 입력은 조회한 CR 하나뿐이다(추가 요청 없음).

| CR | `stop_reason` |
|---|---|
| 정리 중(`deletionTimestamp` 있음, 응답 상태 `deleting`) | null |
| `spec.desiredState`가 `Running` | null |
| `Workspace.idle_stopped`(desiredState `Stopped`이고 annotation `k8slab.io/idle-stopped-generation`이 `metadata.generation`과 같음) | `idle` |
| 그 밖(desiredState `Stopped`) | `user` |

- annotation이 없거나, ASCII 숫자가 아니거나, generation과 다르면 `user`다(`Workspace.idle_stopped_generation`이 None이거나 다름). 이 기능 전에 멈춘 workspace도 `user`다.
- 정리 중이면 null이다. 쿠버네티스가 삭제를 시작할 때 generation을 올려 annotation과 어긋나므로, 그대로 두면 유휴로 멈춘 것도 `user`로 보인다. 정리 중에는 멈춘 이유보다 `deleting`이 중요하다.
- 그 밖에는 `status`와 상관없이 원하는 상태로 정한다. 멈추는 중(`running`·`pending`인데 원하는 상태가 `stopped`)과 `failed`에도 같은 표로 싣는다.
- 값 목록(`idle`, `user`)은 응답 enum 하나에 둔다. CR에는 없는 응답 전용 개념이라 `models/`가 아니라 `schemas/workspace_response.py`에 둔다(`response_status`와 같은 자리).

### 응답별 값
| 응답 | 값 |
|---|---|
| 생성 | null(생성 요청은 늘 `Running`이다) |
| 중지 | 보통 `user`. 이미 유휴로 멈춘 것을 다시 중지하면 `idle`(바뀌는 것이 없어 generation이 오르지 않는다) |
| 시작 | null |
| 목록·상세 | 위 표대로 |

### 예시
- `/docs` 응답 예시에 `stop_reason`을 더한다. 목록 예시에는 `idle`로 멈춘 항목을 하나 둔다(필드의 쓰임이 보이게).
- 응답 예시가 응답 스키마로 검증되는 기존 테스트가 그대로 지킨다.

## 동시 요청과 경합
| 상황 | 결과 |
|---|---|
| 조회 뒤 operator가 유휴로 멈춤 | 조회한 CR 기준이라 이번 응답은 null. 다음 조회부터 `idle` |
| 유휴 중지 직후 유저가 중지 | 바뀌는 것이 없어 계속 `idle`(PRD "규칙") |
| 유휴 중지 뒤 유저가 시작 → 중지 | 시작에서 generation이 올라 null, 다음 중지는 `user` |
| operator의 유휴 중지와 유저 중지가 겹침 | 유저 쪽이 먼저 쓰이면 operator의 resourceVersion 조건 patch가 거절돼 `user`, operator 쪽이 먼저면 `idle` |
| 유휴로 멈춘 것을 삭제 | 정리 중이라 null(위 "값 계산") |

## 에러 케이스
없다. 값은 조회한 CR에서 계산만 하고 실패하지 않는다. 기존 에러(401·404·500)는 그대로다.

## 의존 리소스
- `Workspace.idle_stopped`(`models/workspace_models.py`, 034)
- OpenAPI 스냅샷 `backend/openapi.json`과 콘솔 예시 `console/src/test/apiExamples.ts`(루트 `CLAUDE.md`, `docs/031-api-openapi-snapshot/spec.md`). 콘솔이 값을 읽는 것은 `ui-workspace-idle-reason`이다.

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 값 계산 표의 행마다(정리 중 → null, Running, idle, annotation 없음·다름·숫자 아님 → user), 상태와 상관없음(멈추는 중·`failed`) | 단위(응답 모델) |
| 목록·상세·생성·중지·시작 응답에 `stop_reason`이 실림, 이미 유휴로 멈춘 것의 중지 응답은 `idle` | 단위(`TestClient`, 가짜 저장소) |
| 응답 예시가 스키마로 검증됨, OpenAPI 스냅샷, 콘솔 예시 대조 | 단위(기존 테스트), 콘솔 `npm test` |
| 실제 유휴 자동 중지 뒤 API가 `idle`을 돌려줌, 다시 시작 → null, 유저 중지 → `user` | 클러스터(`tests/k8s/`, 034의 유휴 테스트에 API 조회를 더함) |

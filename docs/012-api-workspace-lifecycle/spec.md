# SPEC: api-workspace-lifecycle

로그인한 유저가 자기 workspace를 중지·시작하는 API 두 개다. CR의 `spec.desiredState`만 `WorkspaceRepository.set_desired_state`로 바꾸고 바로 응답한다. 반영(replicas 0/1, `status`)은 operator가 한다. 응답 모양, 경로 이름 규칙, 404 규칙, 공통 에러는 `docs/010-api-workspace/spec.md`를 그대로 따른다.

## 공통

### 경로와 응답
| 동작 | Method & Path | 바꾸는 값 |
|---|---|---|
| 중지 | `POST /api/v1/workspaces/{name}/stop` | `desiredState=Stopped` |
| 시작 | `POST /api/v1/workspaces/{name}/start` | `desiredState=Running` |

- **동작 경로로 둔다**: 콘솔 버튼과 1:1이고, 다른 spec 필드를 바꿀 길을 열지 않는다(PRD "범위 제외"). `PATCH {desired_state}`는 본문 검증 규칙만 늘어난다.
- **Request**: header `Authorization: Bearer <access_token>`(필수), path `name`(제약 없음, `api-workspace` "이름 규칙"). 본문은 받지 않는다. 보내도 무시한다.
- **Response**: `200`, `WorkspaceResponse`(`api-workspace`와 같다). 반영 전이라 `desired_state`만 바뀌고 `status`는 이전 값일 수 있다.
  - 생성(201)·삭제(204)처럼 반영을 기다리지 않는 보통 코드를 쓴다. 요청한 것(`desiredState` 변경)은 응답 시점에 끝났기 때문이다. 202는 쓰지 않는다.

### 비즈니스 로직 단계
중지·시작이 같고 바꿀 값만 다르다.
1. 이름이 `WorkspaceName` 형식이 아니면 `WORKSPACE_NOT_FOUND`(쿠버네티스를 부르지 않는다).
2. `WorkspaceRepository.get(유저 ID, name)`. 없거나 정리 중이면 `WORKSPACE_NOT_FOUND`(상세·삭제와 같은 `_find_active`).
3. `set_desired_state(owner_id, name, 값)`. 이미 같은 값이어도 쓴다(아래 "같은 값도 쓰는 이유").
   - `WorkspaceNotFound`(조회 뒤에 사라짐) → `WORKSPACE_NOT_FOUND`.
   - 돌려받은 CR이 정리 중(조회 뒤에 삭제가 시작됨) → `WORKSPACE_NOT_FOUND`. 정리 중인 CR에 쓴 값은 의미가 없고(operator는 정리만 한다), `deleting` 응답은 상세 규칙과 어긋난다.
4. 돌려받은 CR을 `WorkspaceResponse`로 돌려준다.

- **멱등 기준은 `desired_state`다**: 관찰된 `status`는 보지 않는다. `desired_state=running`인 `failed`·`pending`을 시작해도 값이 그대로라 아무것도 바뀌지 않고 성공한다(operator가 계속 회복을 시도한다).
- **같은 값도 쓰는 이유**: 2단계에서 조회한 값이 같다고 건너뛰면, 조회와 쓰기 사이에 다른 요청이 쓴 값을 덮지 못한다. 예: `Stopped`에서 시작(A)과 중지(B)를 차례로 눌렀는데 B의 조회가 A의 쓰기보다 먼저면, B는 건너뛰고 A의 `Running`이 남는다(유저의 마지막 의도는 중지). 같은 값의 merge patch는 generation을 올리지 않으므로(`component-operator-workspace` 넘김 규칙) 항상 써도 멱등이다. 대가는 요청마다 PATCH 하나다(코드 리뷰에서 찾음).
- **`Tenant` 준비는 확인하지 않는다**(PRD "규칙"): `Tenant`가 `Ready`가 아니면 operator가 apply를 미루고(중지는 예외로 바로 반영), 동시 실행 한도는 operator가 `failed`(`quota_exceeded`)로 보여 준다.

### 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 없음, 정리 중, 잘못된 이름, 남의 것(유저 네임스페이스만 보므로 없음과 같다) | `WORKSPACE_NOT_FOUND` | 404 |
| 조회 뒤에 사라짐, 조회 뒤에 삭제가 시작됨 | `WORKSPACE_NOT_FOUND` | 404 |
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
| 쿠버네티스 연결 실패·타임아웃·5xx, 권한 없음(RBAC 403), 예상 밖 4xx | `unknown_error` | 500 |

- 새 `ErrorEnum`은 없다. 입력 본문이 없어 400도 없다(OpenAPI에 400을 붙이지 않는다).
- 검사 순서는 `api-workspace`와 같다: 현재 유저(401) → 이름 형식 → 조회.

### 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 workspace를 동시에 중지(또는 시작) | 둘 다 200. 둘 다 같은 값을 쓴다. 결과는 같다 |
| 중지와 시작이 동시에 | 둘 다 200, 나중에 쓴 값이 남는다(last write wins). 조회한 값으로 건너뛰지 않으므로 나중 요청이 사라지지 않는다. operator는 남은 값으로 반영한다. 응답의 `desired_state`가 최종 값과 다를 수 있고, 콘솔은 폴링으로 맞춘다 |
| 중지·시작과 삭제가 동시에 | 조회 시점에 따라 200 또는 404. 200이어도 삭제가 이긴다(CR이 정리된다) |
| 응답을 못 받은 클라이언트의 재시도 | 멱등이라 같은 결과 |

- 낙관적 잠금(`resourceVersion`)은 쓰지 않는다. 겨루는 것은 같은 유저의 두 버튼뿐이고, 마지막 의도가 남는 것이 맞다. 유휴 자동 중지와 유저 시작이 겹치는 경우는 `component-idle-stop`에서 정한다.

- **의존 리소스**: `CurrentUser`, `WorkspaceRepository`(`get`, `set_desired_state`). API 서비스 계정의 `workspaces` `patch` 권한은 이미 있다(`deploy/rbac/api.yaml`).

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 200과 응답 본문, 멱등(같은 값도 쓰고 `generation`은 그대로), 중지·시작이 겹칠 때 나중 요청이 남음, 404 규칙(없음·정리 중·잘못된 이름), 조회 뒤 사라짐·삭제 시작 → 404, 401, 본문을 보내도 무시 | 단위(가짜 저장소, `TestClient`) |
| OpenAPI에 두 경로가 있고 200·401·404·500만 있음 | 단위(`test_workspace_router.py`, 기존 엔드포인트별 OpenAPI 테스트와 같은 방식) |
| API 서비스 계정 권한으로 한 바퀴: 생성 → `running` → 중지 → `stopped`·Pod 없음·PVC 그대로 → 시작 → `running`·중지 전에 쓴 파일이 남음. 같은 요청 반복에 `generation`이 오르지 않음 | 클러스터(`tests/k8s/`, k3d + 테스트 안에서 operator 실행) |

- 클러스터 테스트의 반복 중지는 같은 값의 merge patch가 실제로 generation을 올리지 않음을 확인한다. 서비스가 항상 쓰므로 이것이 멱등의 근거다.
- 파일 유지는 테스트가 Pod 안에서 PVC 경로에 파일을 쓰고(exec), 다시 띄운 Pod에서 읽어 확인한다. PVC `uid`가 같은 것도 함께 본다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `component-metering` | 중지 요청 시각이 아니라 `phase`가 `Running`을 벗어난 시각으로 구간을 닫는다. 이 API는 과금에 관여하지 않는다 |
| `component-idle-stop` | 같은 `set_desired_state`로 `Stopped`를 쓴다. 유저 시작과 겹치면 last write wins이므로, 우선순위가 필요하면 그 기능에서 정한다 |
| `ui-workspace-list` | `desired_state`와 `status`가 다른 동안 "중지 중"·"시작 중"으로 보여 주고 폴링한다. 버튼은 `desired_state`로 고른다(`running`이면 중지, `stopped`이면 시작). `deleting`이면 둘 다 끈다 |

## 확인 필요
- 없음

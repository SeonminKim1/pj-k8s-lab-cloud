# SPEC: api-workspace-access

workspace 응답에 접속 URL(`url`)을 더하고, 상세 응답에만 노트북 토큰(`token`)을 더한다. 새 경로는 없다. URL은 CR의 `status.url`을 쓰고, 토큰은 Secret `{이름}`의 `token`에서 읽는다. 경로, 이름 규칙, 404 규칙, 검사 순서, 공통 에러는 `docs/010-api-workspace/spec.md`를 그대로 따른다.

## 응답 변경

### `WorkspaceResponse`에 `url` 추가
목록·생성·중지·시작·상세가 함께 쓰는 응답이다.

| 필드 | 타입 | 설명 |
|---|---|---|
| `url` | str 또는 null | 접속 URL(`{scheme}://{host}[:{port}]/`). CR `status.url`을 그대로 싣는다. operator가 아직 쓰지 않았으면 null |

- **상태와 상관없이 싣는다**(PRD "하는 일"). 목록의 `deleting` 항목도 값이 있으면 싣는다. 열기 버튼을 켤지는 콘솔이 `status`로 정한다.
- 생성 응답은 operator가 반영하기 전이라 늘 null이다.
- 이 기능에서 `docs/010-api-workspace/spec.md` "다른 기능에 넘기는 규칙"의 "목록 항목에는 넣지 않는다"를 바꾼다. URL은 비밀이 아니고(`CLAUDE.md` "노트북 접속 URL") CR에 이미 있어 목록 비용이 늘지 않는다. 토큰만 상세에 둔다.

### 상세 응답 `WorkspaceDetailResponse`
`WorkspaceResponse`의 필드 전부에 아래 하나를 더한다. 상세(`GET /api/v1/workspaces/{name}`)만 이 모델을 돌려준다.

| 필드 | 타입 | 설명 |
|---|---|---|
| `token` | str 또는 null | 노트북 토큰(43자). 소유자에게만 보인다. 쓸 수 있는 토큰이 없으면 null(아래 "토큰이 null인 경우") |

- **평평한 필드로 둔다**: `access: {url, token}`처럼 묶지 않는다. 기존 응답과 같은 모양이고, 접속 값이 있는 타입은 지금 notebook 하나다.
- 콘솔은 `{url}lab?token={token}`으로 연다(`docs/013-domain-workspace-notebook/spec.md` 넘김 규칙). 링크를 만드는 것은 콘솔이다.
- **`Cache-Control: no-store`**: 상세의 200 응답에 붙인다. 토큰이 브라우저·프록시 캐시에 남지 않게 한다. 404·500과 다른 API의 응답에는 토큰이 없어 붙이지 않는다.

## API: workspace 상세 (변경)
- **Method & Path**: `GET /api/v1/workspaces/{name}`(그대로)
- **Request**: 그대로. header `Authorization`(필수), path `name`(제약 없음)
- **Response**: `200`, `WorkspaceDetailResponse`, header `Cache-Control: no-store`
- **비즈니스 로직 단계**
  1. 이름이 `WorkspaceName` 형식이 아니면 `WORKSPACE_NOT_FOUND`(그대로).
  2. `WorkspaceRepository.get(유저 ID, name)`. 없거나 정리 중이면 `WORKSPACE_NOT_FOUND`(그대로).
  3. 유저 네임스페이스의 Secret `{name}`에서 토큰을 읽는다. 이 CR의 uid가 Secret의 ownerReferences에 있을 때만 쓴다. 기준은 `K8sService.get_secret_token`과 같다.
  4. CR과 토큰으로 `WorkspaceDetailResponse`를 만들어 돌려준다.

### 토큰이 null인 경우
| 상황 | 이유 |
|---|---|
| Secret 없음(404) | operator가 아직 만들지 않음(`Tenant` 준비 전, 반영 전) |
| ownerReferences에 이 CR uid가 없음 | 같은 이름을 지웠다 다시 만드는 경합 중의 옛 Secret, 또는 operator가 만들지 않은 Secret |
| `token` 키가 없거나 형식이 틀림 | 손으로 고친 Secret. operator가 다음 반영에서 새 토큰으로 바꾼다 |

- null은 "아직 준비 안 됨"만 뜻한다. 읽기 실패는 null로 숨기지 않고 500이다(아래 에러 케이스). 콘솔은 null이면 잠시 뒤 다시 부른다.

### 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 없음, 정리 중, 잘못된 이름, 남의 것 | `WORKSPACE_NOT_FOUND` | 404(그대로) |
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401(그대로) |
| CR 조회 실패: 쿠버네티스 연결 실패·타임아웃·5xx, RBAC 403, 예상 밖 4xx | `unknown_error` | 500(그대로) |
| Secret 조회 실패: 연결 실패·타임아웃·5xx, 403(API RoleBinding 없음), 예상 밖 4xx | `unknown_error` | 500 |

- 새 `ErrorEnum`은 없다.
- Secret 조회 403은 정상 흐름에서는 나지 않는다. API의 Secret RoleBinding은 operator가 `Tenant`를 `Ready`로 만들기 전에 만들고, workspace는 `Tenant`가 `Ready`일 때만 만들어진다. 손으로 지웠거나 배포 설정이 틀렸을 때만 나므로 500으로 드러낸다.

### 동시 요청과 경합
| 상황 | 결과 |
|---|---|
| CR 조회 뒤 삭제가 시작됨 | Secret이 남아 있으면 토큰과 함께 200. 소유자 본인의 토큰이라 문제없다. 다음 조회부터 404 |
| CR 조회 뒤 같은 이름으로 다시 만들어짐 | 옛 CR uid로 확인하므로 새 Secret은 맞지 않아 null. 새 CR의 토큰은 다음 조회에서 보인다 |
| operator가 토큰을 처음 만드는 중 | null 또는 토큰. 만든 뒤에는 바뀌지 않는다(재발급 없음) |

### 비밀 처리
- 토큰은 응답 본문에만 싣는다. 로그·에러 메시지·예외에 싣지 않는다. Secret 요청의 쿠버네티스 에러 메시지는 `K8sService`가 이미 지운다(`backend/CLAUDE.md` `k8s_service.py`).
- 토큰을 담는 객체는 `WorkspaceDetailResponse`뿐이다(`K8sSecretService`는 `str`을 돌려준다). `token` 필드를 repr에서 뺀다(`Field(repr=False)`). pydantic repr에는 필드가 모두 나오기 때문이다.
- 500으로 가는 Secret 예외는 원래 예외를 잇지 않는다(`__cause__`·`__context__` 없음). Starlette는 500 핸들러를 부른 뒤에도 예외를 다시 올려 uvicorn이 traceback을 남기므로, 이 성질이 로그에 Secret 본문이 실리지 않는 이유다.
- 목록·생성·중지·시작은 Secret을 읽지 않는다.

## 의존 리소스
- `CurrentUser`, `WorkspaceRepository`(그대로)
- 유저 네임스페이스의 Secret 조회: API 서비스 계정의 `k8slab-api-secret-reader` RoleBinding(`get`만, `tenant_manifests.py`). 어느 객체로 읽을지는 PLAN에서 정한다(`K8sService`는 지금 operator 전용이다).

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| `url` 매핑(값 있음·없음, 목록의 `deleting` 포함), 상세의 `token`(있음, 위 null 세 경우), Secret 조회 실패 → 500, 404 규칙 유지, `Cache-Control: no-store`, 목록·중지·시작 응답에 `token` 필드가 없음 | 단위(가짜 저장소·가짜 Secret 조회, `TestClient`) |
| API 서비스 계정 권한으로 상세를 불러 토큰을 받고, 그 URL·토큰으로 JupyterLab에 들어감(`127.0.0.1:8080` + `Host` 헤더) | 클러스터(`tests/k8s/`, k3d + operator) |

- 남의 workspace는 유저 네임스페이스만 보므로 404다. 단위 테스트로 충분하다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `ui-workspace-list` | 목록의 `url`이 있고 `status`가 `running`이면 열기를 켠다. 누르면 상세를 불러 `{url}lab?token={token}`으로 연다. 토큰을 저장하지 않는다. `token`이 null이면 "준비 중"으로 보고 다시 부른다 |
| `component-idle-stop` | 토큰은 API가 아니라 operator가 Secret에서 직접 읽는다 |
| 배포 | 콘솔이 `{url}lab?token=`으로 열면 토큰이 쿼리에 실린다. Traefik·프록시 access log를 켜면 원문이 남으므로 끈 채로 두거나 쿼리를 지운다. TLS 전에는 실제 유저에게 열지 않는다(`docs/013-domain-workspace-notebook/spec.md` 배포 행). 쿼리 대신 `/login` POST로 여는 방식은 `ui-workspace-*`에서 정한다 |
| 이후 workspace 타입 추가 | 접속 값이 다른 타입은 `url`·`token`의 의미를 그 기능에서 다시 정한다 |

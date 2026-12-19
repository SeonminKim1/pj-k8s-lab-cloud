# PLAN: api-workspace-access

## 설계 결정
### 토큰 Secret 읽기는 읽기 전용 클래스로 나눈다
- **새 클래스 `K8sSecretService`**: `CoreV1Api`와 타임아웃만 받는다. 메서드는 `get_secret_token` 하나다. API는 이 객체만 가지므로, 코드에도 하위 리소스를 쓰는 길이 없다.
- **operator 코드는 그대로 둔다**: `K8sService`는 `K8sSecretService`를 생성자로 받아 `get_secret_token`을 넘겨준다. `workspace_reconcile_service`는 바꾸지 않는다.
- **에러 변환은 한 곳에 둔다**: 지금 `K8sService._call`에 있는 변환을 모듈 함수 `call_converted`로 뺀다. 변환 내용은 쿠버네티스 에러 → `K8sTransientError`·`K8sRejectedError`, Secret 메시지 지우기, `ignore_statuses`다. 두 클래스가 이 함수를 함께 쓴다. 동작은 바뀌지 않는다.
- **같은 파일에 둔다**: `K8sSecretService`는 `k8s_service.py`에 둔다. 에러 변환과 Secret 메시지 지우기 규칙(`call_converted`, `_SENSITIVE_KINDS`, `_scrubbed_message`)을 한 파일에 모아 두기 위해서다. 스택 규칙 "외부 시스템은 `<name>_service.py`의 클래스 하나로 감싼다"의 예외이고, `backend/CLAUDE.md`에 적는다. 모듈 docstring의 "operator만 쓴다"도 고친다.
- **버린 대안**: API에서 `K8sService`를 그대로 쓰는 안. 변경은 가장 작다. 하지만 API가 apply·delete 메서드를 가진 객체를 갖게 되고, 그것을 막는 것이 RBAC뿐이 된다.

### 상세 응답
- `WorkspaceService.get_workspace`는 `WorkspaceDetailResponse`를 돌려준다. 토큰은 CR uid로 소유를 확인해 읽는다(`namespace_for(owner.id)`, 이름, `workspace.uid`).
- `Cache-Control: no-store`는 HTTP 관심사라 라우터가 `Response` 인자로 붙인다. 서비스는 헤더를 모른다.
- `WorkspaceDetailResponse`는 `WorkspaceResponse`를 상속하고 `token`만 더한다. `from_workspace(workspace, token=...)`로 만든다.

## 변경 파일
- `src/schemas/`
  - `workspace_response.py`: `WorkspaceResponse`에 `url` 추가. `WorkspaceDetailResponse`(`token`) 추가. example 상수 `WORKSPACE_RESPONSE_EXAMPLE`에 `url`, 새 `WORKSPACE_DETAIL_RESPONSE_EXAMPLE` 추가.
- `src/services/`
  - `k8s_service.py`: `call_converted` 모듈 함수 추출, `K8sSecretService` 추가, `K8sService`가 `secrets: K8sSecretService`를 받아 `get_secret_token`을 넘겨준다.
  - `workspace_service.py`: 생성자에 `secrets: K8sSecretService`. `get_workspace`가 토큰을 읽어 `WorkspaceDetailResponse`를 돌려준다.
- `src/routers/`
  - `workspace_router.py`: 상세의 반환 타입을 `WorkspaceDetailResponse`로 바꾼다(`WorkspaceResponse`로 남으면 FastAPI가 `token`을 조용히 거른다). 200 example, `Cache-Control: no-store` 헤더(200만), description(토큰은 상세에만).
- `src/core/`
  - `dependencies.py`: `build_k8s_secret_service(api_client, request_timeout_s)`. `build_k8s_service`가 이것을 만들어 넘긴다. `get_k8s_secret_service`(요청마다), `get_workspace_service`에 연결.
- `tests/`
  - `fakes.py`: `FakeSecretService`(토큰 표, 실패 주입).
  - `test_workspace_schemas.py`: `url` 매핑, 상세 모델, repr에 토큰이 없음, example이 스키마를 통과하는지.
  - `test_workspace_service.py`: 토큰 있음, null 경우(가짜가 None), 조회 실패가 그대로 올라감, 404면 Secret을 읽지 않음, 목록·중지·시작은 Secret을 읽지 않음.
  - `test_workspace_router.py`: 상세의 `token`과 `Cache-Control`(404에는 없음), 목록·중지·시작 응답에 `token` 키 없음, Secret 조회 실패 → 500.
  - `test_openapi.py`: 상세 200 스키마가 `WorkspaceDetailResponse`이고, 목록 항목 스키마에 `token`이 없음.
  - `test_k8s_service.py`: 기존 토큰 테스트를 `K8sSecretService`로 옮긴다. 특히 `test_get_secret_token_errors`(메시지 지우기, 원래 예외를 잇지 않음)를 빠뜨리지 않는다. `K8sService`가 넘겨주는지 하나.
  - `test_dependencies.py`: 조립이 바뀐 부분.
  - `tests/k8s/test_workspace_notebook.py`: API 서비스 계정 클라이언트(`api_sa_client`)로 저장소와 `K8sSecretService`(`build_k8s_secret_service`)를 만들고, 그 `WorkspaceService`로 상세를 부르고, 받은 URL·토큰으로 JupyterLab `lab`에 200으로 들어가는 테스트 하나.
- 문서
  - `backend/CLAUDE.md` 고유 모듈: `k8s_service.py`(API는 `K8sSecretService`만 쓴다, 클래스 하나 규칙의 예외), `workspace_service.py`(상세가 Secret을 읽음), `workspace_response.py`(`url`, 상세 모델, `token` repr 제외).
  - `docs/010-api-workspace/spec.md`: "응답 `WorkspaceResponse`" 표에 `url` 행, "다른 기능에 넘기는 규칙"에서 목록에 URL을 싣게 된 것.
  - `docs/013-domain-workspace-notebook/spec.md` "다른 기능에 넘기는 규칙"의 `api-workspace-access` 행: URL은 모든 응답, 토큰만 상세.
  - `README.md` API 표: 상세 설명에 "접속 URL·토큰".
  - `docs/design-notes.md`, `docs/roadmap.md`: 완료 때.

## 데이터 변경
- 없음. CRD, RBAC, DB는 바꾸지 않는다. API의 Secret `get` 권한은 이미 유저 네임스페이스마다 있다(`tenant_manifests.py`의 `k8slab-api-secret-reader`).

## 외부 의존성
- 상세 요청마다 쿠버네티스 요청이 하나 늘어난다(Secret `get`). 목록·생성·중지·시작은 그대로다.
- 새 패키지 없음.

## 리스크 / 확인할 것
- **operator 회귀**: `_call`을 옮기므로 기존 `test_k8s_service.py`와 operator 클러스터 테스트(`test_workspace_notebook.py`의 토큰 유지·재생성)가 그대로 통과해야 한다.
- **토큰 노출**: 500 로그에 토큰이 실리는 길이 없는지 본다. Secret 응답 본문은 예외에 싣지 않는다. 그리고 토큰이 든 응답 객체는 로그에 남기지 않는다.
- **`WorkspaceService` 생성자 변경**: 기존 단위 테스트가 모두 새 인자를 넘기도록 함께 고친다.

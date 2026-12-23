# PLAN: api-quota

SPEC: `docs/028-api-quota/spec.md`. API 쪽은 기존 읽기 API(사용량, 토큰 읽기)의 모양을 따르고, operator 쪽은 RoleBinding 렌더러 하나를 더한다.

## 변경 파일
### API
| 레이어 | 파일 | 바꾸는 것 |
|---|---|---|
| `src/schemas/` | `quota_response.py`(새) | `QuotaItem`(`used`, `limit`), `QuotaResponse`(`workspaces`, `cpu_millicores`, `memory_bytes`), `/docs` 예시 `QUOTA_EXAMPLE` |
| `src/services/` | `k8s_service.py` | 읽기 전용 래퍼 `K8sQuotaService.get_quota(namespace, name) -> QuotaState \| None`(404면 None, 그 밖은 `call_converted`가 바꾼 예외를 올린다). `QuotaState`는 `hard`·`used`(키 → 수량 문자열) |
| `src/services/` | `quota_quantity.py`(새, 순수 함수) | 수량 문자열 → 정수(`parse_quantity`, 배율, 올림). 해석할 수 없으면 None |
| `src/services/` | `quota_service.py`(새) | `QuotaService.get_quota(user)`: SPEC 비즈니스 로직 단계 1~5. Quota 이름·키는 `tenant_manifests.py` 상수를 import한다 |
| `src/routers/` | `quota_router.py`(새) | `GET /quota`. 서비스 하나를 부른다. 401·500은 라우터 수준, 400(`TENANT_NOT_READY`)은 엔드포인트 `responses` |
| `src/core/` | `dependencies.py` | `get_k8s_quota_service`, `get_quota_service`(`get_tenant_repository` 재사용). Quota 읽기는 API만 쓰므로 operator용 `build_*`는 두지 않는다 |
| `src/main.py` | | 라우터 등록(`prefix="/api/v1"`) |

### operator
| 파일 | 바꾸는 것 |
|---|---|
| `src/services/tenant_manifests.py` | `API_QUOTA_READER_NAME = "k8slab-api-quota-reader"`, `_api_quota_reader`. `namespaced` 맨 뒤에 둔다(리소스 일곱, docstring의 "여섯"도 고친다) |
| `deploy/rbac/api.yaml` | ClusterRole `k8slab-api-quota-reader`(`resourcequotas` `get`). "operator가 가진 동사만" 주석 |

`tenant_service.py`·`deploy/rbac/operator.yaml`은 바꾸지 않는다. 반영은 매니페스트 목록을 그대로 apply하고, operator는 `rolebindings` `create`·`patch`와 `resourcequotas` `get`을 이미 갖는다.

### 설계 대안
| 대안 | 결과 |
|---|---|
| `K8sSecretService`에 Quota 읽기를 더한다 | 버림. 이름이 내용과 달라지고, 토큰 읽기만 하는 상세 API가 Quota 읽기까지 끌어온다 |
| operator의 `K8sService.quota_counts`를 쓴다 | 버림. `K8sService`에는 쓰기 메서드가 있어 API에 주지 않는다(`backend/CLAUDE.md`) |
| `K8sService.quota_counts`가 `K8sQuotaService`를 쓰게 바꾼다 | 하지 않음. 동작이 같은 기존 코드를 이 기능에서 고칠 이유가 없다(범위 밖) |
| `Tenant` 준비 확인을 `workspace_service`와 함께 쓰는 함수로 뺀다 | 버림. 생성은 없을 때 `ensure`하고 이 API는 하지 않아 동작이 다르다. 같은 부분은 세 줄이다 |
| 변환을 서비스 안에 둔다 | 버림. 단위·올림·잘못된 값은 순수 함수로 따로 시험하는 편이 단순하다(`usage_summary.py`와 같은 방식) |

## 데이터 변경
- 없음. DB를 쓰지 않는다.
- 쿠버네티스 쪽: 유저 네임스페이스마다 RoleBinding 하나가 는다. 기존 네임스페이스는 operator 다음 반영에서 생긴다(마이그레이션 없음). 되돌릴 때는 ClusterRole을 지우면 RoleBinding이 무력해진다.

## 외부 의존성
- 새 패키지 없음. `kubernetes`의 `CoreV1Api.read_namespaced_resource_quota`, `kubernetes.utils.parse_quantity`를 쓴다.

## 테스트
| 파일 | 확인 |
|---|---|
| `tests/test_quota_quantity.py`(새) | CPU 배율, 메모리 바이트, 올림, 잘못된 값 None |
| `tests/test_quota_service.py`(새) | 정상 값, `Tenant` 없음·status 없음·`Pending`·`Failed`·지워지는 중, Quota 404, `status` 키 없음, 값을 해석할 수 없음, 403·일시적 오류는 그대로 올림, `used > limit` |
| `tests/test_k8s_service.py` | `K8sQuotaService`: 404 → None, 403 → `K8sRejectedError`, 값 옮기기 |
| `tests/test_quota_router.py`(새) | 200 형태, 401, 400, `/docs` 예시가 스키마를 통과 |
| `tests/test_tenant_manifests.py` | 리소스 일곱의 순서·이름, 새 RoleBinding 대상 |
| `tests/test_tenant_service.py` | `_ALL_KINDS`에 RoleBinding 하나 더(apply 목록 비교) |
| `tests/test_dependencies.py` | `get_k8s_quota_service`·`get_quota_service` 조립 |
| `tests/test_deploy_manifests.py` | `deploy/rbac/api.yaml`에 `API_QUOTA_READER_NAME` ClusterRole이 있고, 동사가 `operator.yaml`의 `resourcequotas` 동사 안에 든다(SPEC "operator가 가진 동사만") |
| `tests/k8s/test_operator_tenant.py` | 새 RoleBinding이 생기고 대상이 API 계정인지. `Tenant`가 `Ready`가 되면 권한 상승 검사를 통과한 것이다 |
| `tests/k8s/test_rbac.py` | API 계정: 자기 네임스페이스 Quota `get` 허용, 다른 유저·시스템 네임스페이스 `get` 거절, `list`·`watch`·`create`·`patch`·`delete` 거절 |
| `tests/k8s/test_quota_api.py`(새) | operator를 띄워 workspace 하나를 Running까지 만든 뒤 API 응답이 Quota `status`와 같은지. 모듈 `OPERATOR_ENV_OVERRIDES`로 바꾼 CPU·메모리 한도가 응답에 보이는지 |

## 문서
- `docs/009-component-operator-tenant/spec.md` "유저 네임스페이스 리소스" 표와 처리 흐름(RoleBinding 셋)
- `backend/CLAUDE.md` 고유 모듈: `quota_service.py`·`quota_router.py`·`quota_response.py`, `k8s_service.py`(읽기 래퍼 셋), `tenant_manifests.py`(리소스 일곱)
- `docs/getting-started.md` API 표, `docs/roadmap.md`, `docs/design-notes.md`(권한 검사가 존재 확인보다 먼저라 `Tenant`를 먼저 읽는 결정)

## 리스크 / 확인할 것
- **권한 상승 검사**: operator가 새 RoleBinding을 `bind` 없이 만들 수 있다는 SPEC 판단은 클러스터 테스트(`test_operator_tenant.py`가 `Ready`가 되는지, operator 로그에 권한 거절이 없는지)로 확인한다.
- **기존 유저**: 배포 직후 operator 반영 전에는 500이다. 배포 확인 때 operator 재시작 뒤 기존 계정으로 한 번 불러 본다.
- **사용량 늦음**: Quota 컨트롤러가 `used`를 다시 세기 전에는 이전 값이다. 클러스터 테스트는 값이 맞을 때까지 기다린다(고정 sleep 금지).

## 변경: 2026-12-24 코드 리뷰 반영
- `quota_service.py`: `Ready` 뒤 Quota 조회 403을 `TENANT_NOT_READY`와 경고 로그로 바꾼다(SPEC 에러 케이스 변경, 유저 결정). 그 밖의 거절·일시적 오류는 그대로 500. 그래서 위 "리스크"의 "기존 유저: 배포 직후 500"은 이제 "준비 중"이다.
- `quota_quantity.py`: Decimal `ArithmeticError`(Overflow)도 None, 2^53 - 1 초과도 None.
- `tests/test_deploy_manifests.py`: `resourceNames`로 좁힌 operator 규칙은 동사 계산에서 뺀다. `deploy/rbac/operator.yaml`: `resourcequotas` 규칙에 Quota 읽기 RoleBinding이 기대고 있다는 주석.

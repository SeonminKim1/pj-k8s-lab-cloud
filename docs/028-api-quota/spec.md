# SPEC: api-quota

PRD: `docs/028-api-quota/prd.md`. 이 기능은 두 가지를 바꾼다.
- 자기 쿼터를 돌려주는 API 하나를 연다.
- operator가 유저 네임스페이스에 API용 RoleBinding을 하나 더 만든다.

## API: 내 쿼터 조회
- **Method & Path**: `GET /api/v1/quota`
- **설명**: 현재 유저의 workspace 개수, CPU, 메모리 한도와 사용량을 돌려준다. 값은 유저 네임스페이스의 ResourceQuota `status`를 그대로 바꾼 것이다.
- **Request**: header `Authorization: Bearer <access_token>`(필수). 쿼리·body 없음(쿼리가 와도 무시한다).

### 경로를 정한 이유
| 후보 | 결과 |
|---|---|
| `/api/v1/users/me/quota` | 버림. 사용량 API가 `/api/v1/usage`라 같은 성격의 "내 것" 조회와 모양이 달라진다 |
| `/api/v1/workspaces/quota` | 버림. `quota`는 올바른 workspace 이름이라 상세 경로와 겹친다(`docs/021-api-workspace-sizes/spec.md`와 같은 이유) |
| `/api/v1/quota` | 고름. `/api/v1/usage`와 같은 모양이다 |

### Response `200`, `QuotaResponse`
| 필드 | 타입 | 설명 |
|---|---|---|
| `workspaces` | `QuotaItem` | workspace 개수. 정리 중인 것도 센다 |
| `cpu_millicores` | `QuotaItem` | CPU 요청 합(1코어 = 1000) |
| `memory_bytes` | `QuotaItem` | 메모리 요청 합(바이트) |

`QuotaItem`
| 필드 | 타입 | 설명 |
|---|---|---|
| `used` | int | 지금 사용량. 0 이상 |
| `limit` | int | 한도. 0 이상 |

예:
```json
{
  "workspaces": {"used": 3, "limit": 10},
  "cpu_millicores": {"used": 1500, "limit": 2000},
  "memory_bytes": {"used": 3221225472, "limit": 4294967296}
}
```

- `used`가 `limit`보다 클 수 있다. 한도를 줄이면 이미 있는 것은 지워지지 않기 때문이다. 콘솔이 막대를 100%에서 자른다.
- 필드 이름의 단위는 크기 API(`cpu_millicores`, `memory_bytes`)와 같다. 화면이 같은 형식 함수를 쓴다.

### 값을 읽는 곳
| 응답 | ResourceQuota | 키 |
|---|---|---|
| `workspaces` | `user-workspace-count` | `count/workspaces.k8slab.io` |
| `cpu_millicores` | `user-quota` | `requests.cpu` |
| `memory_bytes` | `user-quota` | `requests.memory` |

- 한도는 `status.hard`, 사용량은 `status.used`에서 읽는다. `spec.hard`는 읽지 않는다. 거절에 실제로 쓰이는 것은 Quota 컨트롤러가 반영한 `status`다.
- `requests`만 읽는다. operator가 `limits.*`도 같은 값으로 두고(`docs/009-component-operator-tenant/spec.md`), 템플릿의 requests와 limits도 같다.
- 사용량은 Quota 컨트롤러가 센 값이다. 끝나지 않은 Pod는 Ready 전이어도 들어간다. 생성·삭제 직후에는 잠깐 늦을 수 있다(콘솔 폴링이 다음에 맞춘다).

### 값 바꾸기
- `kubernetes.utils.parse_quantity`(`Decimal`)로 바꾼다. CPU는 1000을 곱한다.
- 정수가 아니면 올림한다. 쿠버네티스는 CPU를 밀리코어 아래로 저장하지 않으므로 보통 일어나지 않는다. 올림을 고른 이유는 사용량을 덜 보이지 않게 하고, 형식 때문에 500이 나지 않게 하기 위해서다.
- 값이 없거나, 해석할 수 없거나(무한대·NaN·음수·지수가 너무 큰 값 포함), 2^53 - 1(콘솔 JavaScript가 정확히 다루는 가장 큰 정수)을 넘으면 아래 "Quota 미준비"로 본다.

### 비즈니스 로직 단계
1. `Tenant` CR(이름 = 유저 ID)을 읽는다. 없거나, `Ready`가 아니거나(`Pending`, `Failed`, 아직 status 없음), 지워지는 중이면 `TENANT_NOT_READY`다.
2. 네임스페이스는 `namespace_for(유저 ID)`로만 정한다. 다른 유저를 고르는 입력은 없다.
3. Quota 두 개를 차례로 `get`한다(`list`는 쓰지 않는다).
4. 둘 중 하나라도 아래 "Quota 미준비"면 `TENANT_NOT_READY`다.
5. 세 항목을 정수로 바꿔 돌려준다.

- **`Tenant`를 먼저 읽는 이유**: API의 Quota 권한은 RoleBinding이 생겨야 있다. 쿠버네티스는 객체가 있는지 보기 전에 권한을 검사하므로, 반영 전 네임스페이스의 Quota `get`은 404가 아니라 403이다. `Tenant`는 RoleBinding까지 모두 만든 뒤에만 `Ready`가 되므로, `Ready`를 먼저 보면 가입 직후의 정상 대기가 500이 되지 않는다(API는 `tenants` `get` 권한이 이미 있다).
- `Tenant`가 없을 때 다시 만드는 것은 생성 API만 한다(GET에 부수 효과를 두지 않는다).
- 쓰기는 없다. 같은 요청을 동시에·여러 번 보내도 결과는 그 시점의 Quota 값이다.

**Quota 미준비**: `Tenant`는 `Ready`인데 아래 중 하나다(낡은 `Ready`, `docs/010-api-workspace/spec.md`와 같은 경우).
- Quota나 네임스페이스가 없다(404). RoleBinding은 있는데 운영자가 Quota를 지운 경우 등이다.
- `status.hard`나 `status.used`에 위 키가 없다(Quota 컨트롤러가 아직 세지 않음).

### 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
| `Tenant`가 없음, `Ready`가 아님, 지워지는 중 | `TENANT_NOT_READY`(기존) | 400 |
| Quota 미준비(위) | `TENANT_NOT_READY` | 400 |
| `Tenant`는 `Ready`인데 Quota 조회가 403(아래 세 경우, 권한 설정 실수) | `TENANT_NOT_READY` | 400, 경고 로그 |
| 403이 아닌 거절, 클러스터 연결 실패·시간 초과·5xx, 유저 조회 중 DB 실패 | `unknown_error` | 500 |

- 새 `ErrorEnum`은 없다.
- **`Ready` 뒤의 403도 `TENANT_NOT_READY`로 답하는 이유**(코드 리뷰에서 바꿈): 정상 흐름에서도 이 403이 세 경우에 생긴다.
  - 운영자가 네임스페이스를 지웠는데 `Tenant`가 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`, 기본 60초)까지 `Ready`로 남은 동안. RoleBinding도 네임스페이스와 함께 사라지므로 404가 아니라 403이다.
  - 가입 직후 `Ready`가 된 순간에 apiserver의 RBAC 캐시가 새 RoleBinding을 아직 못 본 동안.
  - 이 기능을 배포한 직후 기존 유저 네임스페이스에 RoleBinding이 아직 없는 동안.
  - 셋 모두 기다리면 풀리므로 콘솔이 "준비 중"으로 보고 다시 부르는 것이 맞다. 권한 설정 실수도 같은 응답이 되므로 숨겨지지 않게 경고 로그를 남기고, 클러스터 테스트(`test_rbac.py`, `test_quota_api.py`)가 권한을 확인한다. 노트북 토큰 읽기(`docs/014-api-workspace-access/spec.md`)는 workspace가 있으면 `Tenant`가 이미 `Ready`라는 보장이 있어 403을 500으로 두지만, 이 API에는 그 보장이 없다.
- 지워지는 중인 네임스페이스는 RoleBinding이 먼저 지워질 수 있어 값을 줄 수도, 준비 중일 수도 있다. 이 경우는 운영자가 `Tenant`나 네임스페이스를 지울 때뿐이다.

## operator 변경: API용 Quota 읽기 RoleBinding
`Tenant` 반영이 유저 네임스페이스에 만드는 리소스가 여섯에서 일곱으로 는다(`docs/009-component-operator-tenant/spec.md` "유저 네임스페이스 리소스").

| 종류 | 이름 | 내용 |
|---|---|---|
| RoleBinding | `k8slab-api-quota-reader` | ClusterRole `k8slab-api-quota-reader`(`resourcequotas` `get`)를 서비스 계정 `k8slab-system/k8slab-api`에 묶는다 |

- **ClusterRole을 새로 둔다**: 기존 `k8slab-api-secret-reader`에 규칙을 더하면 이름이 내용과 달라진다. 이름을 바꾸면 기존 네임스페이스에 옛 이름의 RoleBinding이 남는다(server-side apply는 지우지 않는다).
- **순서**: 기존 RoleBinding 둘 뒤, 마지막에 apply한다. `Ready`는 지금처럼 모두 만든 뒤에만 된다.
- **operator의 `bind` 권한은 늘리지 않는다**: operator가 `resourcequotas` `get`을 이미 클러스터 전체로 가지고 있어, 쿠버네티스가 RoleBinding 생성을 허락한다(권한 상승 검사). Secret ClusterRole에 `bind`가 필요했던 것은 operator에게 그 권한이 없었기 때문이다.
- **기존 유저**: 다음 반영에서 RoleBinding이 생긴다. 그 전의 조회는 위 403(준비 중)이다.
- **설치**: `deploy/rbac/api.yaml`에 ClusterRole `k8slab-api-quota-reader`를 더한다. ClusterRoleBinding은 두지 않는다.
- **이 ClusterRole에는 operator가 가진 동사만 넣는다**: operator에게 없는 동사를 더하면 RoleBinding apply가 권한 상승으로 거절되어 `Tenant`가 `Ready`가 되지 않는다. yaml 주석에도 적는다.
- **함께 고칠 문서**: `docs/009-component-operator-tenant/spec.md`의 "유저 네임스페이스 리소스" 표와 처리 흐름(RoleBinding 셋), `CLAUDE.md` "권한 분리"(PRD 단계에서 고침).

## 확인 방법
| 확인 | 방법 |
|---|---|
| 응답 값이 Quota `status`와 같다 | k3d 클러스터 테스트: workspace를 만들고 Running이 된 뒤, API 응답과 Quota `status`를 비교한다 |
| CPU·메모리 한도 환경 변수가 응답에 반영된다 | 클러스터 테스트: operator 설정(`OPERATOR_ENV_OVERRIDES`)으로 한도를 바꿔 응답 `limit`을 본다 |
| 권한 범위 | 클러스터 테스트(`api_sa_client` 가장): 자기 네임스페이스 Quota `get`만 되고, 다른 유저·시스템 네임스페이스 `get`과 자기 네임스페이스 `list`·`watch`·`create`·`patch`·`delete`는 403 |
| `Tenant` 미준비·Quota 미준비·`Ready` 뒤 403(준비 중, 경고 로그)·그 밖의 거절과 연결 실패(500) | 가짜 저장소로 서비스 테스트 |
| 값 바꾸기(단위, 올림, 키 없음) | 순수 함수 단위 테스트 |
| 응답 형태·401 | 라우터 테스트 |

## 의존 리소스
| 리소스 | 쓰는 곳 |
|---|---|
| `CurrentUser` | 인증, 유저 ID |
| `Tenant` CR(`TenantRepository`) | 준비 확인 |
| ResourceQuota `user-workspace-count`, `user-quota`(쿠버네티스 API) | 값 |
| `namespace_for`(`models/k8s_names.py`) | 네임스페이스 이름 |
| `WORKSPACE_COUNT_QUOTA_NAME`, `QUOTA_NAME`, `WORKSPACE_COUNT_KEY`(`services/tenant_manifests.py`) | Quota 이름·키. 다시 적지 않는다 |
| `kubernetes.utils.parse_quantity` | 수량 바꾸기 |

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `ui-quota` | 한도는 이 응답의 `limit`만 쓴다(콘솔에 10을 적지 않는다). `TENANT_NOT_READY`는 "준비 중"으로 보이고 다음에 다시 부른다(가입 직후뿐 아니라 잠깐씩 생길 수 있다). 500 등 실패는 다른 화면(사이드바, 목록)을 막지 않는다. `used > limit`이면 막대를 100%에서 자르고, `limit`이 0이면 0으로 나누지 않는다. 단위 형식은 크기 API와 같은 함수를 쓴다. 부르는 때와 주기는 `ui-quota`가 정한다 |
| `domain-workspace-gpu-preset` | GPU Quota 키를 더하면 이 응답에 `gpu` 항목을 더한다 |
| Quota 이름·키를 바꾸는 수정 | `tenant_manifests.py`의 상수만 고친다. 이 API는 같은 상수를 읽는다 |

## 확인 필요
- 없음

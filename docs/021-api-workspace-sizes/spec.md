# SPEC: api-workspace-sizes

PRD: `docs/021-api-workspace-sizes/prd.md`. 크기 프리셋 목록을 돌려주는 API 하나다. 값은 `SIZE_PRESETS`(사양)와 `UNIT_PRICES`(단가)를 읽어 바꾸기만 한다.

## API: 크기 프리셋 목록
- **Method & Path**: `GET /api/v1/workspace-sizes`
- **설명**: 크기 프리셋 전체를 사양·시간당 단가와 함께 돌려준다. 생성 API에서 `size`를 생략할 때 쓰는 기본 크기도 알려 준다.
- **Request**: header `Authorization: Bearer <access_token>`(필수). 쿼리·body 없음(쿼리가 와도 무시한다).

### 경로를 정한 이유
| 후보 | 결과 |
|---|---|
| `/api/v1/workspaces/sizes` | 버림. `sizes`는 올바른 workspace 이름이라 `/workspaces/{name}`(상세)와 겹친다. 라우트 순서로 피할 수는 있지만 그 이름의 workspace를 상세로 볼 수 없게 된다 |
| `/api/v1/workspace-sizes` | 고름. workspace 경로 밖이라 겹치지 않는다 |

### Response `200`, `WorkspaceSizeListResponse`
| 필드 | 타입 | 설명 |
|---|---|---|
| `items` | list[`WorkspaceSizeResponse`] | 크기 프리셋 전체. `WorkspaceSize` 선언 순서(작은 것부터) |
| `default_size` | str(enum) | 생성 요청에서 `size`를 생략하면 쓰는 크기. 생성 요청 모델과 같은 상수 `DEFAULT_WORKSPACE_SIZE`를 읽는다(지금 `small`) |

`WorkspaceSizeResponse`
| 필드 | 타입 | 설명 |
|---|---|---|
| `size` | str(enum `small`·`medium`·`large`) | 생성 API의 `size`에 넣는 값 |
| `cpu_millicores` | int | CPU 양(1코어 = 1000). requests·limits에 같은 값이다 |
| `memory_bytes` | int | 메모리 양(바이트). requests·limits에 같은 값이다 |
| `storage_bytes` | int | 디스크(PVC) 용량(바이트). 과금하지 않는다 |
| `price_per_hour` | int | 지금 적용되는 단가(정수 원/시간). 컴퓨트만이다 |

예:
```json
{
  "items": [
    {"size": "small", "cpu_millicores": 500, "memory_bytes": 1073741824, "storage_bytes": 5368709120, "price_per_hour": 100},
    {"size": "medium", "cpu_millicores": 1000, "memory_bytes": 2147483648, "storage_bytes": 10737418240, "price_per_hour": 200},
    {"size": "large", "cpu_millicores": 2000, "memory_bytes": 4294967296, "storage_bytes": 21474836480, "price_per_hour": 400}
  ],
  "default_size": "small"
}
```

### 값 형식을 정한 이유
| 후보 | 결과 |
|---|---|
| 쿠버네티스 표기 문자열(`500m`, `1Gi`) | 버림. 콘솔이 수량 표기를 해석해야 하고, 쿠버네티스 표기가 공개 계약이 된다 |
| 표시용 문자열(`0.5 vCPU`, `1GB`) | 버림. 문구는 화면이 정한다 |
| 정수 기본 단위(밀리코어, 바이트) | 고름. 정확하고(소수 없음) 단위가 하나라 콘솔이 형식만 맞추면 된다 |

- 바꾸기는 `kubernetes.utils.parse_quantity`(공식 클라이언트, `Decimal`을 돌려준다)로 한다. CPU는 1000을 곱한다.
- 정수가 아닌 값(예: `0.5m`, 바이트 단위 아래가 남는 메모리)과 무한대(`inf`, `parse_quantity`가 받는다)는 쓰지 않는다. 그런 프리셋이 생기면 실행 중에는 응답을 만들 때 예외로 500이 된다. **배포 전에 테스트가 막는다**: 실제 프리셋 전부의 바꾼 값이 정수이고 0보다 큰지 확인한다.
- 단가 필드 이름은 내부 이름(`unit_price`)이 아니라 `price_per_hour`다. 다른 필드처럼 단위를 이름에 드러낸다. 단위는 원/시간 정수로 `UNIT_PRICES`와 같다. 사용량 API의 금액(`amount`, 문자열 `Decimal`)과 달리 계산 결과가 아니라서 정수 그대로 둔다.

### 비즈니스 로직 단계
1. `WorkspaceSize`를 선언 순서대로 돈다.
2. 크기마다 `SIZE_PRESETS[size]`의 cpu·memory·storage를 정수 기본 단위로 바꾸고, `UNIT_PRICES[size]`를 단가로 넣는다.
3. 기본 크기 상수 `DEFAULT_WORKSPACE_SIZE`(생성 요청 모델의 `size` 기본값도 이것이다)를 `default_size`로 넣는다.
4. 쿠버네티스·DB를 부르지 않는다(인증 의존성 제외). 상수만 읽으므로 응답은 프로세스 안에서 항상 같다.

- 크기를 더하면 `WorkspaceSize`, `SIZE_PRESETS`, `UNIT_PRICES` 셋에 함께 넣어야 한다. 하나라도 빠지면 기존 테스트가 실패한다(`tests/test_workspace_models.py`, `tests/test_usage_segment_models.py`의 키 일치). 이 API는 코드 수정 없이 따라온다.
- 단가는 구간을 열 때 스냅샷한다(`CLAUDE.md` "과금"). 응답 뒤 단가가 바뀌면 그 뒤에 여는 구간부터 새 단가다. OpenAPI 설명에 적는다.

### 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
| 유저 조회 중 DB 실패(인증 의존성) | `unknown_error` | 500 |

- 입력이 없어 400은 없다. 모르는 쿼리는 무시한다(다른 GET과 같다).
- 프리셋 값 형식이 틀려 생기는 500은 위의 테스트로 배포 전에 막는다.

### 동시성·반복
- 상태가 없는 조회라 동시 요청·반복 요청 모두 같은 결과다.
- 캐시 헤더는 두지 않는다. 콘솔은 만들기 대화상자를 열 때 한 번 부르고, 요청이 apiserver에 가지 않아 부하가 작다.

### 의존 리소스
| 리소스 | 쓰는 곳 |
|---|---|
| `CurrentUser` | 인증 |
| `SIZE_PRESETS`(`models/workspace_models.py`) | 사양 |
| `UNIT_PRICES`(`models/usage_segment_models.py`) | 단가 |
| `DEFAULT_WORKSPACE_SIZE`(`models/workspace_models.py`, 생성 요청 모델도 쓴다) | `default_size` |
| `kubernetes.utils.parse_quantity` | 수량 바꾸기 |

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `ui-workspace-create` | 크기 선택지는 이 응답의 `items` 순서대로 그리고, 처음 선택은 `default_size`다. 단위 바꾸기(바이트 → GiB 등)와 문구는 콘솔이 정한다. 단가는 "지금 기준"이라고 보인다. 디스크는 과금하지 않는다고 보인다 |
| `domain-workspace-gpu-preset` | GPU 양을 더하면 이 응답에 필드를 더한다(정수 개수). 크기 셋 목록의 키 일치 테스트에 GPU 프리셋도 든다 |
| 단가·사양을 바꾸는 수정 | 상수를 고친다. 이 API와 콘솔은 따라온다. `/docs` 예시(`WORKSPACE_SIZE_LIST_EXAMPLE`)는 손으로 적은 값이라 함께 고친다(실제 응답과 다르면 테스트가 실패한다) |

## 확인 필요
- 없음

# PLAN: component-tenant-quota-double

## 변경 파일
| 파일 | 바뀌는 것 |
|---|---|
| `backend/src/core/operator_settings.py` | `DEFAULT_QUOTA_CPU = "4"`, `DEFAULT_QUOTA_MEMORY = "8Gi"` |
| `backend/tests/test_operator_settings.py` | `test_defaults`의 기대값 |
| `backend/tests/k8s/test_operator_tenant.py` | 기본값으로 띄운 operator의 Quota 기대값 `"4"`·`"8Gi"` |
| `backend/tests/k8s/test_quota_api.py`·`test_workspace_api.py` | 기본 한도를 적은 주석 |
| `docs/deploy.md` | "자원 예산": 한도가 노드보다 커서 한 유저가 노드를 다 쓸 수 있다는 대가 |
| `docs/getting-started.md` | 환경 변수 표 기본값 |

## 설계 결정
- 코드 기본값만 바꾼다. prod overlay에 값을 적는 안은 로컬과 운영의 기본이 갈라져 버렸다.
- 설정 객체를 직접 만드는 단위 테스트는 자기 값(`"2"`·`"4Gi"`·`"1500m"`)을 넣으므로 그대로 둔다. 기본값으로 operator를 띄우는 k8s 테스트만 고친다.
- 이미 있는 유저는 `Tenant` daemon의 server-side apply가 다음 반영에서 바꾼다. 마이그레이션 작업이 없다.

## 확인
- `uv run pytest`·ruff·mypy, k8s 통합 테스트(`tests/k8s`).
- 로컬 k3d에 새 operator를 올려 이미 있는 유저의 ResourceQuota가 4·8Gi로 바뀐 것과 콘솔 사이드바 한도를 본다.

작업은 `docs/050-ui-list-and-toast-polish/task.md` T1이다.

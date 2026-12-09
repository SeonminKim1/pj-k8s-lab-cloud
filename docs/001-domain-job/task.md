# TASK: domain-job

경로는 모두 `backend/` 기준이다. 병렬 단계도 작업 확인을 받으며 하나씩 진행한다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다.

## 실행 흐름
1. (병렬) T1, T3
2. (병렬) T2, T4
3. (순차) T5
4. (병렬) T6, T7

## 작업
- [x] T1 [domain-job] 형식 규칙과 job 모델 — 선행: 없음
  - `models/k8s_names.py`, `models/job_models.py`
  - 테스트: `tests/test_k8s_names.py`
- [x] T2 [domain-job] 매니페스트 생성 — 선행: T1
  - `services/job_templates.py`
  - 테스트: `tests/test_job_templates.py`
- [x] T3 [domain-job] 에러 항목과 시계 — 선행: 없음
  - `ErrorEnum`에 3개 추가, `core/clock.py`(`Clock`, `SystemClock`)
  - 테스트: `tests/test_clock.py`
- [x] T4 [domain-job] job 저장소 + 저장소 통합 테스트 — 선행: T1
  - `repository/job_repository.py`: id 변환, 내부 충돌 예외, 인덱스, 사용 중 슬롯, insert 충돌 변환, soft delete
  - `pyproject.toml` `integration` 마커, 통합 테스트 fixture(전용 DB `k8s_lab_test`)
  - 테스트: `tests/integration/test_job_repository.py`
- [x] T5 [domain-job] job 서비스 + 서비스 테스트 — 선행: T2, T3, T4
  - `services/job_service.py`: `create_job`, `delete_job`
  - 테스트: `tests/test_job_service.py`
- [x] T6 [domain-job] 의존성 조립, lifespan, 모듈 문서 — 선행: T5
  - `core/dependencies.py`, `main.py` lifespan(연결, 인덱스, 종료)
  - `backend/CLAUDE.md` "고유 모듈" 갱신
- [x] T7 [domain-job] 서비스 동시성 통합 테스트와 README — 선행: T5
  - 테스트: `tests/integration/test_job_service.py`
  - 루트 `README.md`: 통합 테스트 실행 방법

# IMPLEMENT: component-idle-stop

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 모델·설정 기반과 판정 순수 함수. 하나씩 진행한다.
- ✔ T1 완료 — `Workspace.resource_version`·`idle_stopped_generation`(ASCII 숫자만)·`idle_stopped`, 설정 `idle_timeout_s`·`notebook_endpoint`(scheme·호스트만), 가짜 저장소 `put` 확장, `aiohttp` 명시. pytest 1110 통과
- ✔ T3 완료 — `services/notebook_activity.py`(`judge_status`·`judge_kernels`). 판정 표의 행마다 38개 테스트(실측 응답 모양). pytest 1148 통과
- ■ 1단계 완료 — 다음: 2단계 T2(저장소 `stop_idle`)

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`·`uv run ruff format .` 통과
- [ ] 레이어 규칙 준수(새 `ErrorEnum` 없음)
- [ ] spec의 정상·에러 케이스를 직접 실행해 확인(클러스터 테스트, `install.sh local` 배포 operator)
- [ ] `uv run pytest`, `uv run pytest -m k8s` 통과
- [ ] 이번 변경으로 틀려진 문서를 고침
- [ ] task.md 체크리스트 모두 완료

## 메모

# IMPLEMENT: domain-workspace-notebook

## 진행
- [x] T1 모델·설정·접속 값 규칙
- [ ] T2 하위 리소스 래퍼
- [ ] T3 권한
- [ ] T4 렌더러 + operator 반영
- [ ] T5 클러스터 테스트
- [ ] T6 문서

## 확인
- T1: `uv run ruff check .`, `uv run pytest` 762개 통과. 독립 리뷰 고칠 것 없음(토큰 숨김을 `field(repr=False)`로 바꿈)
- TASK 단계 사전 실측(임시 네임스페이스 `nbspike`, 지움): `JUPYTER_TOKEN` secretKeyRef로 토큰 적용(맞으면 200, 없음·틀림 403), 시작 로그 `?token=...`·요청 로그 `[secret]`로 가림, Traefik 경유 커널 websocket 동작, 토큰 인증 요청은 Origin 검사를 건너뜀

## 메모
- 설정 포트에 scheme 기본 포트(`https`+`443`)를 주면 URL에 `:443`이 붙는다. 기본 포트면 비운다(배포 문서에 적는다, T6)

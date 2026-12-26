# IMPLEMENT: component-tenant-quota-double

## 진행 기록
- ✔ T1 완료(`docs/050-ui-list-and-toast-polish/task.md`): `DEFAULT_QUOTA_CPU` `"4"`, `DEFAULT_QUOTA_MEMORY` `"8Gi"`, 기본값 테스트 둘, k8s 테스트 주석, `docs/deploy.md`·`docs/getting-started.md`.

## 직접 확인
- 단위 테스트 1283개 통과.
- k8s 통합 테스트(`k3d-k8s-lab`): 처음 전체 실행에서 `test_restores_changed_resources`가 실패했다. 손으로 바꾼 Quota가 돌아오는지 보는 기대값에 옛 기본값 `"2"`가 남아 있었다(리뷰에서 찾지 못한 곳). `"4"`로 고친 뒤 그 파일 7개 통과, 나머지 102개는 첫 실행에서 통과.
- 로컬 앱 클러스터(`k8s-lab-app`)에 새 operator를 배포하고 1분 안에, 이미 있던 유저 네임스페이스 96곳의 `user-quota`가 모두 `requests.cpu 4`·`requests.memory 8Gi`로 바뀌었다(손으로 한 일 없음).
- 체험 계정 `GET /api/v1/quota`: `cpu_millicores.limit` 4000, `memory_bytes.limit` 8589934592. 콘솔 사이드바 "/ 4 vCPU"·"/ 8 GiB".

## 체험 계정 개수 한도 (추가, 2026-12-27)
- 체험 계정 예외를 지우고 개수 한도를 10으로. 백엔드 테스트 1283개 통과, 로그인 화면 안내 문구와 테스트, `CLAUDE.md`·`backend/CLAUDE.md`·`getting-started.md`·045·046 SPEC·로드맵 마일스톤 문장.

## spec과 달라진 점
- 없음.

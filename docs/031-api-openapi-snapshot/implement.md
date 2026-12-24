# IMPLEMENT: api-openapi-snapshot

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작. 백엔드 스냅샷과 콘솔 검사기는 서로 기대지 않는다. 하나씩 진행한다.
- ✔ T1 완료. `render_openapi`, `scripts/export_openapi.py`, `openapi.json`(1,863줄), 형식·스냅샷 테스트. 빈 환경(`env -i`)에서도 스크립트가 돈다. `uv run pytest` 1,082개 통과.
- ✔ T2 완료. `console/scripts/openapiContract.ts`(검사기 `checkExample`·`checkErrorResponses`)와 규칙별 테스트 19개. 검사기에서 추가 필드 검사와 모르는 키워드 검사를 잠시 끄면 해당 테스트 2개가 실패하는 것을 확인했다. `erasableSyntaxOnly` 때문에 생성자 매개변수 프로퍼티 대신 필드를 쓴다. `npm test` 1,211개 통과, typecheck·build 통과.
- ■ 1단계 완료. 다음은 2단계 T3(예시 모음과 실제 대조).

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] 백엔드 `uv run ruff check .`, `uv run ruff format .`, 콘솔 `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙 준수(백엔드 로직은 `src/core/openapi.py`, 스크립트는 얇게)
- [ ] 완료 기준 실측(응답 필드 이름을 바꾸면 스냅샷 테스트 → 콘솔 대조 테스트 순서로 실패)
- [ ] 백엔드 `uv run pytest`, 콘솔 `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] 스택의 추가 완료 항목(`/redoc` example은 바뀌지 않음, 화면 변경 없음)
- [ ] 이번 변경으로 틀려진 문서를 고침 (고친 문서: )
- [ ] task.md 체크리스트 모두 완료

## 메모
- 이슈 트래커가 설정돼 있지 않아 이슈를 만들지 않았다.

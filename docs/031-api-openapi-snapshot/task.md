# TASK: api-openapi-snapshot

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4

## 작업
- [ ] T1 [api-openapi-snapshot] 백엔드 스냅샷: `render_openapi`, `scripts/export_openapi.py`, `openapi.json` 생성, 스냅샷·형식 테스트 — 선행: 없음
- [ ] T2 [api-openapi-snapshot] 콘솔 대조 검사기 `scripts/openapiContract.ts` + 규칙별 단위 테스트 — 선행: 없음
- [ ] T3 [api-openapi-snapshot] 예시 모음 `src/test/apiExamples.ts`, 데이터 계층 테스트·`apiClient.test.ts`·`e2e/layout.spec.ts`가 예시를 쓰게(요청 본문은 보낸 값이 예시와 같은지 단언), 진짜 대조 `scripts/apiContract.test.ts`. 완료 기준 실측(필드 이름을 바꿔 두 테스트가 차례로 실패) — 선행: T1, T2
- [ ] T4 [api-openapi-snapshot] 문서 갱신: `docs/getting-started.md`(스냅샷 명령, CI), `backend/CLAUDE.md`·`console/CLAUDE.md` 고유 모듈, `docs/design-notes.md`(한눈에 보기 포함), roadmap — 선행: T3

위험한 작업(마이그레이션, 권한, 돈, 동시성, 외부 쓰기)이 없어 `(리뷰)` 작업은 없다.

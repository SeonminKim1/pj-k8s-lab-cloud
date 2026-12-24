# TASK: ui-quota

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4
5. (순차) T5

T2(lib)는 T1의 타입만 쓰지만, 작업 확인을 하나씩 받으므로 순서대로 한다.

## 작업
- [x] T1 [ui-quota] types + data: `src/types/quota.ts`, `src/data/quotaRepository.ts`(`getQuota`, 응답 검사). 테스트 `quotaRepository.test.ts`: 정상 변환, 필드 누락·음수·소수·문자열·`2^53` 이상이면 `UNKNOWN_ERROR`, 400 `tenant_not_ready`이면 `TENANT_NOT_READY`, 모르는 필드 무시, `signal` 전달 — 선행: 없음
- [x] T2 [ui-quota] lib 순수 로직 + 테스트: `src/lib/quota.ts`(`workspaceFingerprint`, `shouldFetchQuota`, `quotaReducer`, `quotaCard`). 테스트 `quota.test.ts`: 지문이 순서와 무관하고 상태·원하는 상태 변화에 바뀜, 30초 경계(보낸 시각 기준 29.9초/30초, 목록 응답 간격이 30초 + 지연일 때 매번 부름), 값 없음이면 늘 부름, 상태 전이(값이 있으면 준비 중·실패에도 유지), 카드 문장(남음/닿음/넘침/`limit` 0), 단위 한 번만(같은 단위/다른 단위), 진행 바 비율 100%에서 자름 — 선행: T1
- [x] T3 [ui-quota] hook + 테스트 (리뷰): `src/hooks/useQuota.ts`, `src/hooks/useQuotaContext.ts`, `useConsoleLayout.ts`에 연결. 테스트 `useQuota.test.ts`(가짜 타이머): 처음 한 번 부름, 목록 `load`가 `ready`가 아니면 무시(초기 `[]`), 목록 응답마다 규칙대로만 부름, 진행 중이면 넘김, `retry`는 취소 후 다시, 언마운트 때 취소·늦은 응답 무시, 401이면 로그인 처리, 세션 없음. `useConsoleLayout.test.ts`에 `quota` 전달 한 건 — 선행: T2
- [x] T4 [ui-quota] components + 테스트: `QuotaBar`(새), `QuotaOverview`(새), `AppSidebar` 쿼터 줄과 CSS. 테스트: `QuotaBar`(폭, 100% 자름, 닿음 표시, `aria-hidden`), `QuotaOverview`(상태 4가지 문구, 로딩·준비 중·실패의 최소 높이 클래스, 카드 3장 글자, "다시 시도" `aria-label`과 초점 이동), `AppSidebar`(쿼터 `ready`면 "N / L Workspace", 아니면 목록 기준 줄) — 선행: T3
- [x] T5 [ui-quota] pages 연결 + 확인 + 문서: `ConsoleLayoutPage`(`QuotaContext`, 사이드바 `quota`), `UsagePage`(`QuotaOverview`). `UsagePage.test.tsx`에 쿼터 영역이 월 사용량 로딩·에러와 따로 보이는 것. 확인 명령 5개. 브라우저 확인(`npm run dev` + 로컬 백엔드·operator·k3d): 가입 직후 준비 중 → 카드, 시작·중지·삭제 뒤 30초 안에 바뀜, Network에서 쿼터 요청이 목록 요청보다 적음, 한도를 낮춰 주의색과 넘침, 360px·1280px, 키보드 초점, 콘솔 에러 없음. `npm run preview`로 빌드 결과 확인, 바뀐 화면 파일을 web-design-guidelines(`.claude/vendor/web-design-guidelines/references/command.md`)로 점검. 스크린샷을 `implement.md`에. 문서: `docs/getting-started.md` 화면 표, `console/CLAUDE.md` 고유 모듈, `docs/design-notes.md`(쿼터 갱신 시점 항목 + 한눈에 보기), `docs/roadmap.md`(체크, 현재 상태와 다음) — 선행: T4

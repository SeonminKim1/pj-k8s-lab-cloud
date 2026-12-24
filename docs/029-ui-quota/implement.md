# IMPLEMENT: ui-quota

## 진행 기록
- ▶ T1 시작 — 쿼터 타입과 `getQuota`(응답 검사)
- ✔ T1 완료 — `types/quota.ts`, `data/quotaRepository.ts`. 응답 좁히기 도우미가 세 번째로 생겨(`console/CLAUDE.md` 규칙) `data/responseShape.ts`로 모으고 `workspaceRepository`·`usageRepository`의 사본을 지웠다(동작 같음). 테스트 `quotaRepository.test.ts`·`responseShape.test.ts`
- ▶ T2 시작 — 쿼터 판단·상태 전이·카드 글자(lib)
- ✔ T2 완료 — `lib/quota.ts`(`workspaceFingerprint`, `shouldFetchQuota`, `quotaReducer`, `quotaCard`·`quotaCards`, `quotaRatio`·`isQuotaReached`). 테스트 25개(30초 경계, "30초 + 지연" 간격 연속 부름 포함)
- ▶ T3 시작 — `useQuota`·`useQuotaContext`, 레이아웃 연결 (리뷰)
- ✔ T3 완료 — 처음 한 번, 목록 성공 응답마다 판단, 진행 중이면 넘김, "다시 시도"는 시도 횟수 상태로 effect가 보냄(이벤트 핸들러에서 effect event를 부르지 않게). 독립 리뷰: 고칠 것 없음. 제안대로 늦은 응답 무시 단언, "보낼 때 지문"·"보낸 시각부터 30초" 테스트 2개를 더함(14개)
- ▶ T4 시작 — `QuotaBar`, `QuotaOverview`, 사이드바 쿼터 줄
- ✔ T4 완료 — 사이드바 `quota` props가 필수라 typecheck를 지키려고 `ConsoleLayoutPage`에서 사이드바에 넘기는 한 줄만 T4에 넣었다. 테스트 33개 통과
- ▶ T5 시작 — 화면 연결, 브라우저 확인, 문서
- ✔ T5 완료
  - 연결: `ConsoleLayoutPage`가 `QuotaContext`를 제공한다. 사용량 화면은 page가 hook 하나만 부르도록 `useUsage`가 Context를 읽어 `quota`로 넘긴다. `ConsoleLayoutPage.test`에 쿼터 조회 가짜를 넣었다(전에는 jsdom에서 실제 요청이 조용히 실패했다). `UsagePage.test`는 기본 쿼터를 준비 중으로 둔다(월 사용량의 "불러오는 중…"과 문구가 겹치지 않게)
  - 브라우저(Playwright Chromium, 로컬 k3d + API + operator, dev `:5173`·preview `:4173`)
    - 새 유저 가입 → 사용량 화면: 쿼터 응답 200, 카드 "0 / 10개", "0 / 2 vCPU"
    - API로 medium·small 만들기 → 사이드바 "2 / 10 Workspace" 29.5초, CPU "1.5 / 2 vCPU"
    - small 중지 → CPU "1 / 2" 30.0초. 다시 시작 + small 하나 더 → "2 / 2 vCPU"·"4 / 4 GiB" 주의색과 닿음 문장 30.0초
    - operator를 `TENANT_QUOTA_CPU=1`로 다시 띄움 → "2 / 1 vCPU", 막대 100%, 주의색
    - preview에서 세 개 삭제 → "0 / 10 Workspace"·"0 / 4 GiB" 30.1초
    - 목록이 멈춘 90초: 목록 GET 3회, 쿼터 GET 3회(30초마다 하나씩, SPEC "30초 근거")
    - 360px: 가로 스크롤 없음(`scrollWidth` 360), 카드 한 열. 펼친 사이드바의 쿼터 줄 확인
    - 콘솔 에러·경고 없음(dev, preview)
    - 스크린샷: `/tmp/ui-quota/`(usage-signup, usage-ready, usage-running, usage-reached, usage-over, usage-360, sidebar-360, preview-empty)
  - 브라우저에서 찾아 고친 것: 메모리 사용량 0이 "0 MiB / 4 GiB"로 단위가 두 번 보였다 → 사용량 0은 "0"(테스트 추가, SPEC 반영)
  - web-design-guidelines 점검: 숫자와 단위("2 vCPU")가 줄바꿈으로 갈라질 수 있어 `nowrap`을 줬다. 고치지 않은 것: 쿼터 영역에 `aria-live`를 두지 않음(SPEC: 조회마다 읽지 않는다, 020 규칙), 제목 `text-wrap: balance`(짧은 한국어 제목이라 효과 없음)
  - 문서: `docs/getting-started.md` 화면 표(레이아웃, `/usage`), `console/CLAUDE.md` 고유 모듈(쿼터 hook·lib, `QuotaBar`, `responseShape`), `docs/design-notes.md` 31절과 한눈에 보기, `docs/roadmap.md`

## spec과 달라진 점
- 사용량 0은 단위 없이 "0"으로 보인다. 한도 글자는 줄바꿈으로 갈라지지 않는다(`spec.md` "단위 한 번만"에 반영).
- 사용량 화면은 `QuotaContext`를 page가 아니라 `useUsage`가 읽는다(page는 hook 하나만 부른다는 스택 규칙). 동작은 같다.
- TASK의 "로딩·준비 중·실패의 최소 높이 클래스" 테스트는 넣지 않았다. 스택 규칙이 클래스 이름 검사를 금하고 jsdom은 높이를 계산하지 않는다. 브라우저에서 확인했다(가입 직후 문구 → 카드로 바뀔 때 월 합계 위치가 같음).

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙(page → hook → lib/data)·에러 표현(기존 `ErrorCode`) 준수
- [x] spec의 정상·에러 케이스를 브라우저에서 확인(`npm run dev`, 위 T5)
- [x] `npm run typecheck`·`npm test`·`npm run build` 통과
- [x] `npm run preview` 확인, 360px·1280px, 콘솔 에러 없음, web-design-guidelines 점검
- [x] `docs/getting-started.md` 화면 표와 `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료
- [ ] 브라우저에서 "준비 중" 문구 보기: 가입 직후 `Tenant`가 바로 `Ready`가 되어(첫 쿼터 응답 200) 실제로는 나타나지 않았다. 단위·컴포넌트 테스트로만 확인했다

## 메모
- 목록이 멈춰 있으면 쿼터도 목록과 같은 수로 부른다(30초에 한 번). 줄어드는 것은 바뀌는 중 5초 구간뿐이다(design-notes 31.1 대가).
- 처음 열 때 목록 전이라 지문이 없어 쿼터를 한 번 더 부른다(T3 리뷰에서 받아들임).

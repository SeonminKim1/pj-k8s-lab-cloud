# PLAN: ui-quota

## 변경 파일
경로는 `console/` 기준이다.

- `src/types/`:
  - `quota.ts`(새): `QuotaItem`(`used`, `limit`), `Quota`(`workspaces`, `cpuMillicores`, `memoryBytes`), `QuotaState`(`loading` / `ready` / `notReady` / `failed`, `ready`만 값).
- `src/errors/`: 없음. 기존 `TENANT_NOT_READY`·`NETWORK_ERROR`·`UNKNOWN_ERROR`·`AUTH_INVALID_TOKEN`을 쓴다.
- `src/data/`:
  - `quotaRepository.ts`(새): `getQuota({ token, signal })`. `requestJson`으로 부르고 SPEC "응답 검사"대로 바꾼다(snake_case → camelCase).
  - `quotaRepository.test.ts`(새).
- `src/lib/`:
  - `quota.ts`(새), 순수 함수.
    - `workspaceFingerprint(items)`: 이름순 (`name`, `status`, `desiredState`).
    - `shouldFetchQuota({ hasValue, lastFingerprint, fingerprint, lastSentAt, now })`(`lastSentAt`: 마지막으로 성공한 요청을 보낸 시각): SPEC "부르는 때" ①~③.
    - `quotaReducer`: 상태 전이와 "이전 값이 있으면 둔다" 규칙.
    - `quotaCard(item, kind)`: 큰 숫자·한도 글자(단위 한 번만), 진행 바 비율, 한도 닿음 여부, 남은 양 문장.
  - `quota.test.ts`(새).
- `src/hooks/`:
  - `useQuota.ts`(새, 레이아웃 전용). `useReducer(quotaReducer)`, 마지막 지문·보낸 시각은 ref에 두고, 요청을 보낼 때 기록해 성공하면 확정한다.
    - 처음 열릴 때 한 번 부른다.
    - 목록 폴링의 `items`가 바뀌면(성공 응답마다 새 배열) `shouldFetchQuota`로 판단해 부른다. 목록 `load`가 `ready`일 때만 본다(마운트 때의 초기 `[]`는 응답이 아니다).
    - `retry`는 바로 부른다.
    - 요청마다 `AbortController`를 쓴다. 새 요청과 언마운트 때 취소하고, 늦게 온 응답은 버린다. 401은 `useAuthFailure`.
  - `useQuotaContext.ts`(새): `QuotaContext`와 읽기 hook(크기 Context와 같은 모양).
  - `useConsoleLayout.ts`: `useQuota({ load, items })`를 불러 `quota`를 돌려준다.
  - `useQuota.test.ts`(새), `useConsoleLayout.test.ts`(쿼터 전달 한 건).
- `src/components/`:
  - `QuotaBar.tsx`·`.module.css`(새): 진행 바(`aria-hidden`, 두께 `sm` 6px / `md` 8px, 닿음이면 주의색). 사이드바와 카드가 함께 쓴다.
  - `QuotaOverview.tsx`·`.module.css`(새): 사용량 화면 영역(머리, 상태별 문구·다시 시도, 카드 3장).
  - `AppSidebar.tsx`·`.module.css`: `quota` props를 받아 전체 개수 줄을 SPEC 표대로 그린다.
  - `QuotaBar.test.tsx`, `QuotaOverview.test.tsx`(새), `AppSidebar.test.tsx`(쿼터 줄).
- `src/pages/`:
  - `ConsoleLayoutPage.tsx`: `QuotaContext` 제공, 사이드바에 `quota` 전달.
  - `UsagePage.tsx`: 페이지 머리 아래에 `QuotaOverview`(Context의 값과 `retry`).
  - `UsagePage.test.tsx`(쿼터 영역이 월 상태와 따로 보임).
- 문서:
  - `docs/getting-started.md` 화면 표(레이아웃, `/usage`).
  - `console/CLAUDE.md` 고유 모듈(쿼터 hook·Context·컴포넌트).
  - `docs/design-notes.md`(쿼터 갱신 시점), `docs/roadmap.md`.

## 설계 결정
- **쿼터 상태는 레이아웃이 갖는다**: 사이드바는 모든 화면에 있으므로 사용량 화면이 따로 부르면 요청이 겹친다. 목록·크기 목록과 같이 레이아웃 hook + Context로 나눈다.
- **목록 응답 감지는 `items` 배열이 바뀌는 것으로 한다**: 폴링 reducer는 성공 응답마다 새 배열을 넣고(`loaded`), 실패면 `items`를 바꾸지 않는다. 그래서 폴링 hook을 고치지 않고 "성공 응답이 왔다"를 알 수 있다. 다른 이유로 같은 배열이 다시 들어오면 부르지 않는다(놓쳐도 30초 규칙이 다음 응답에서 맞춘다).
- **판단은 lib의 순수 함수로**: 지문·30초·상태 전이를 시간과 네트워크 없이 시험한다. hook은 부르고 취소하는 일만 한다.
- **진행 바를 공통 컴포넌트로**: 두 곳(사이드바, 카드)이 같은 규칙(100%에서 자름, 주의색, 장식)을 쓴다. 스택 규칙(두 화면 이상 → `components/`)을 따른다.

## 데이터 변경
- 스택 연결 값의 데이터 변경 항목: 없음(`localStorage` 키 추가 없음, 쿼터는 메모리에만).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 외부 API 호출: `GET /api/v1/quota`(028, 이미 머지됨). 새 패키지 없음.

## 리스크 / 확인할 것
- **요청 겹침**: 처음 열릴 때의 쿼터 요청과 첫 목록 응답이 거의 동시에 오면 두 번 부를 수 있다. 진행 중이면 새로 부르지 않고 넘긴다(처음 요청이 성공하면 같은 값이다). `retry`만 진행 중 요청을 취소하고 다시 부른다.
- **시간 비교**: 30초 판단은 `Date.now()`로 한다. 테스트는 vitest 가짜 타이머로 시각을 옮긴다.
- **브라우저 확인**: 로컬 k3d에서 실제로 workspace를 시작·중지해 사이드바·카드가 30초 안에 바뀌는지, 한도를 일부러 낮춰(`TENANT_QUOTA_CPU`) 주의색과 넘침(100%에서 자름)을 본다.

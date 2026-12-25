# IMPLEMENT: ui-usage

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 다른 작업이 쓸 사용량 응답 모델을 먼저 정한다.
- ✔ T1 완료 — `types/usage.ts`(`UsageMonth`, `UsageAmount`, `UsageDay`, `UsageWorkspace`, `UsageReport`). 타입만이라 테스트 파일은 없다. 552개 통과. 리뷰: 지적 없음.
- ■ 1단계 완료 — 다음: 2단계 T2 (lib 순수 로직)
- ▶ 2단계 (순차) T2 시작 — 달 계산, 표시 형식, 화면 상태 reducer.
- ✔ T2 완료 — `lib/usageMonth.ts`(형식 검사, 날짜 수, 이동, 비교, UTC 이번 달, repository용 `formatDateInMonth`·`dayInMonth`), `lib/usageFormat.ts`(금액은 정수 부분만 `BigInt` + `Intl`, 시간 분 내림, 날짜·기간·툴팁·축 눈금, `hasUsage`), `lib/usageReducer.ts`(요청 키, 키가 다른 결과 무시, `selectUsageView`, `visibleMonthOf`). 테스트 89개 추가(641개 통과). 리뷰 반영: 실패 때 보일 달을 `visibleMonthOf(state)`로, PLAN·TASK의 함수 이름을 코드에 맞춤.
- ■ 2단계 완료 — 다음: 3단계 T3, T5 (API 호출, components)
- ▶ 3단계 (병렬) T3 시작 — 사용량 API 호출과 응답 검사.
- ✔ T3 완료 — `data/usageRepository.ts`의 `getUsage`(달이 null이면 쿼리 없음, SPEC "응답 검사" 표 전부와 요청·응답 달 비교, 틀리면 전체 `UNKNOWN_ERROR`, 더 있는 필드 무시). 테스트 31개 추가(672개 통과). 리뷰 반영: 네트워크 에러도 그대로 넘기는 테스트. 응답 좁히기 도우미 3개(`asRecord` 등)는 `workspaceRepository`와 같은 비공개 사본이다. 세 번째 repository가 쓰게 되면 `data/`의 공통 모듈로 뺀다.
- ▶ 3단계 (병렬) T5 시작 — recharts 설치, 머리글 링크, 사용량 표시 component.
- ✔ T5 완료 — `recharts`·`react-is` 설치, `AppHeader`(`NavLink` 두 개, 지금 화면은 굵게·밑줄), `UsageMonthNav`(세 상태 공통, 제목 `tabIndex=-1`, 늘 그린 status, 다음 달이 꺼질 때 이전 달로 초점), `UsageSummary`, `UsageDailyChart`(`aria-hidden`, `accessibilityLayer` 끔, 툴팁은 `label`(날짜)로 그날 값을 찾아 `formatDayTooltip`), `UsageDailyTable`(`<details>`, 쓴 날만), `UsageWorkspaceTable`, `UsageTable.module.css`, `lib/usageFormat.ts`에 `daysWithUsage`(PLAN에 없던 작은 추가: 표시할 날 고르기를 component에서 뺌), `test/setup.ts`에 `ResizeObserver` 대체. 테스트 12개 추가(684개 통과). 리뷰 반영: 머리글 줄바꿈 SPEC 문장을 실제 배치(이름 + 링크가 1줄, 이메일·로그아웃이 2줄)에 맞춤, jsdom에서는 svg가 그려지지 않아 의미 없던 `tabindex` 검사를 빼고 브라우저 확인(T7)으로 넘김, 초점 플래그의 전제를 주석으로.
- ■ 3단계 완료 — 다음: 4단계 T4 (흐름 hook)
- ▶ 4단계 (순차) T4 시작 — URL의 달, 요청·취소, 이동을 묶는 `useUsage`.
- ✔ T4 완료 — `hooks/useUsage.ts`(URL `month`의 마지막 값, 틀리거나 이번 달 뒤면 `month`만 지우고 `replace`, (달, 시도 횟수) 키의 effect 하나가 요청·취소, `selectUsageView`로 키가 다른 렌더는 불러오는 중, 이전·다음은 `push`, 401·세션 없음은 `useAuthFailure`), `lib/usageReducer.ts`에 `pendingMonth`(`month` 없는 주소를 새로 고칠 때 제목 유지). 테스트 25개 추가(709개 통과). 구현 중 찾은 것: 불러오는 중에 새로 고침을 끄면 누른 버튼이 꺼져 초점이 사라져서, 새로 고침을 늘 켜 두고 `UsageMonthNav`의 `canReload`를 뺐다(spec 수정). lint가 렌더 중 `new Date()`를 막아 이번 달은 마운트·새로 고침 때 정한다(spec 수정). 리뷰 반영: 렌더마다 view를 모아 이동 뒤 옛 달 값이 없음을 확인하는 테스트(가드를 빼면 실패함을 확인), 뒤로 가기 때 abort 테스트, 틀린 `month`는 `month`만 지운다는 spec 문구.
- ■ 4단계 완료 — 다음: 5단계 T6 (page 연결)
- ▶ 5단계 (순차) T6 시작 — 사용량 page 조립, `/usage` 지연 로딩 라우트.
- ✔ T6 완료 — `pages/UsagePage.tsx`·`.module.css`(`useUsage` 하나, 에러는 늘 그린 `NoticeBar tone="error"`, 다시 시도 뒤 초점은 달 제목, 빈 달은 안내 하나, named·default export), `App.tsx`(`lazy` + 라우트 안 `Suspense`라 조각을 받는 동안 머리글이 남음). 테스트 `UsagePage.test.tsx` 7개, `App.test.tsx` 2개(718개 통과). 빌드: 첫 조각 94.49KB gzip(T5 전 93.15KB), 사용량 조각 122.74KB gzip, recharts 문자열은 사용량 조각에만 있음. 리뷰 반영: 표시·빈 달에서 차트를 그리는지 확인하는 행. Suspense fallback 문구 스타일은 T7에서 보고 정한다.
- ■ 5단계 완료 — 다음: 6단계 T7 (브라우저 확인)
- ▶ 6단계 (순차) T7 시작 — 실제 백엔드·operator·k3d·PostgreSQL에서 사용량 화면 확인.
- ✔ T7 완료 — 아래 "브라우저 확인". 43/43 통과, preview 확인. 코드 변경: 360px에서 workspace 이름이 한 글자씩 끊기고(`twi`/`n`) 기간이 "11"/"일"로 끊겨, 이름 칸에 최소 폭(`5em`)을, 기간 칸에 `word-break: keep-all`을 줬다(`UsageTable.module.css`, `UsageWorkspaceTable.tsx`). 리뷰 반영: 백엔드를 실제로 끈 경우(프록시 502)와 Tab 순서를 따로 확인했다.
- ■ 6단계 완료 — 다음: 7단계 T8 (문서)
- ▶ 7단계 (순차) T8 시작 — README·`console/CLAUDE.md`·design-notes·roadmap·완료 체크리스트.
- ✔ T8 완료 — `README.md` 화면 표(`/usage` 행, 머리글 링크), `console/CLAUDE.md` 고유 모듈(`test/setup.ts` 행 갱신, `AppHeader`·`App.tsx` `lazy`·`usageRepository`·`usageMonth`/`usageFormat`·`useUsage` 행 추가), `docs/design-notes.md` 24절(24.1 차트 라이브러리와 지연 로딩, 24.2 URL이 바뀐 첫 렌더의 옛 값)과 "한눈에 보기" 2줄, `docs/roadmap.md`(체크, 7 console 완료, 현재 상태 25/25, 다음 8 배포), `task.md` 체크. 리뷰 반영: `console/CLAUDE.md`의 recharts 크기(사용량 조각 크기와 혼동)를 실측값에 맞춤, PLAN 때 한 번들 측정 방법(esbuild, recharts·visx)을 `plan.md`에 남김.

- ✔ 코드 리뷰(`/code-review`) 반영 — 5건(모두 nit) 중 3건을 고쳤다. (1) 브라우저 시계가 서버보다 앞서면 아직 오지 않은 달로 갈 수 있어, 다음 달의 끝을 이번 달과 서버의 지금 달(`month` 없는 응답의 달) 중 이른 쪽으로 정했다(`useUsage`, spec 수정). (4) 다음 달을 눌러도 달이 바뀌지 않으면 초점 플래그가 남아 나중에 엉뚱하게 초점을 옮길 수 있어, 플래그를 없애고 hook이 주는 `nextIsLast`로 누를 때 초점을 옮긴다(spec 수정). (5) `UsageDailyTable`이 쓴 날을 직접 거르던 것을 page로 옮겼다(component는 표시 전용). 고치지 않은 2건은 이미 문서에 받아들인 것이다: 다른 달에서 `/usage`로 오면 응답 전까지 제목이 "사용량"(spec "화면 상태"), 조각 받기 실패는 최상위 ErrorBoundary(plan 결정 표). 독립 리뷰 반영: 새로 고침 때 서버의 지금 달도 지워, 화면을 연 채 달이 바뀐 뒤 새로 고침하면 다음 달이 다시 켜진다(테스트 추가). page가 `nextIsLast`를 넘기는 테스트도 더함. 테스트 721개 통과, lint·format·typecheck·build 통과.

## 브라우저 확인 (2026-12-22)
헤드리스 Chromium(playwright-core, 앞 기능과 같은 방식)으로 `npm run dev`와 실제 백엔드·operator·k3d·로컬 PostgreSQL을 확인했다. 스크립트와 로그·스크린숏은 저장소 밖(`/tmp/k8slab-browser/usage.mjs`, `usage-run3.log`, `usage-*.png`)에 두었다. 첫 실행의 실패 4건과 두 번째 실행의 예외는 스크립트 문제였다(축 눈금 선택자, 클릭 직후 옛 합계 영역을 기다림, 앞 실행과 같은 가짜 uid).

**데이터**: 오늘 것은 실제 workspace(`real1`, small)를 90초 돌린 뒤 중지해 일 집계가 반영되기를 기다렸다(94,274ms, 2.62원). 지난달·여러 날·같은 이름 두 항목은 테스트 유저 행을 `daily_usage`에 직접 넣었다. 확인 뒤 넣은 행(12개)과 `real1`을 지웠다.

```sql
INSERT INTO daily_usage (workspace_uid, usage_date, owner_id, workspace_name, usage_ms, price_ms) VALUES
  ('<uid1>', '2026-11-03', '<유저 ID>', 'ml-practice', 5400000, 540000000),
  ('<uid1>', '2026-11-04', '<유저 ID>', 'ml-practice', 3600000, 720000000),
  ('<uid2>', '2026-11-04', '<유저 ID>', 'data-lab', 30000, 3600000),
  ('<uid3>', '2026-12-05', '<유저 ID>', 'twin', 5400000, 540000000),
  ('<uid4>', '2026-12-10', '<유저 ID>', 'twin', 1800000, 720000000),
  ('<uid4>', '2026-12-11', '<유저 ID>', 'twin', 61000, 24400000);
-- 정리: DELETE FROM daily_usage WHERE workspace_uid LIKE '00000000-0000-4000-8000-%';
```

| 확인 | 결과 |
|---|---|
| 들어가기 | 머리글 "사용량" → `/usage`, `aria-current="page"`, 제목 "2026년 12월 (UTC)", 다음 달 꺼짐 |
| 값 대조 | 12월·11월 모두 월 합계, 날짜별 값(쓴 날만), workspace별 합계(순서 포함)가 API 응답을 SPEC 형식으로 바꾼 값과 같다. 일별 합(150.00+200.00+6.78+2.62)과 월 합계(359.40)는 이 데이터에서 같고, 11월은 일별 합 351.00 = workspace별 합 351.00 |
| 같은 이름 | `twin` 두 항목이 기간(12월 5일 / 12월 10일 ~ 12월 11일)으로 따로 보임 |
| 시간 형식 | 30,000ms "1분 미만", 61,000ms·94,274ms "1분"(내림) |
| 차트 | svg가 `aria-hidden` 안에 있고 탭 순서에 들어가는 요소 없음(recharts가 붙이는 `tabindex=-1`만). 가로축 1~31, 세로축 "0원"~"200원", 쓴 날 막대 4개 |
| 툴팁 | 5일 막대에 마우스 → "12월 5일 · 1시간 30분 · 150.00원" |
| 이동 | 이전 달 → `?month=2026-11`(push), 뒤로 → 12월, 앞으로 → 11월, 브라우저 새로고침 뒤에도 11월 |
| URL 직접 입력 | `?month=2026-13`·`?month=2027-01` → `/usage`(이번 달), `?x=1&month=bad` → `/usage?x=1` |
| 빈 달 | `?month=2020-01`: "이 달에는 사용량이 없어요." 하나, 표 없음, 합계 0.00원 |
| 키보드 | 11월에서 "다음 달"에 초점을 두고 Enter → 12월, 초점이 "이전 달"로 옮겨짐 → Enter로 11월. Tab 순서는 Workspace → 사용량 → 로그아웃 → 이전 달 → 다음 달 → 새로 고침이고 차트에는 멈추지 않는다(빈 달이라 "날짜별 값 보기"는 없었다. `<summary>`는 기본으로 초점을 받는다) |
| 실패 | 사용량 요청을 502로 막으면 네트워크 문구와 "다시 시도", 이전 달은 켜짐. 다시 시도 → 초점이 달 제목, 값이 보임. 백엔드(uvicorn)를 실제로 끄고 열어도 Vite 프록시가 502를 돌려 같은 네트워크 문구가 보인다 |
| 연타 | 응답을 0.8초 늦춘 채 이전 달 3번 → 8월만 보이고 옛 요청 2건이 취소됨(`requestfailed`) |
| 401 | 거절되는 토큰으로 `/usage?month=2026-11` → 로그인 화면 → 로그인 뒤 같은 주소로 돌아옴 |
| 360px·데스크톱 | 360px에서 가로 스크롤 없음, 막대가 그려짐, 머리글은 1줄 이름 + 링크·2줄 이메일·3줄 로그아웃. 스크린숏으로 확인(표 줄바꿈 수정 뒤) |
| 브라우저 콘솔 | 앱 에러·경고 없음. 일부러 낸 502·401 리소스 로그만 남는다 |
| `npm run preview` | 목록까지는 `index-*.js`만 받고, 사용량으로 가면 `UsagePage-*.js`를 받는다. 막대 4개, 콘솔 이슈 0. 조각을 1.5초 늦추면 머리글이 남은 채 "불러오는 중…"이 보인다(위치가 page 문구와 거의 같아 fallback 스타일은 두지 않는다) |

확인하지 못한 것:
- **Safari**: 이 환경에는 Chromium만 있다.
- **긴 workspace 이름(30자)의 360px 줄바꿈**: 데이터로 만들지 않았다. 이름 칸은 `overflow-wrap: anywhere`라 넘치지 않는다고 보지만 실제로 보지는 않았다.
- **화면을 연 채 UTC 달이 바뀌는 순간**: 브라우저에서도 테스트에서도 확인하지 않았다. 새로 고침 전까지 다음 달 버튼이 꺼져 있는 대가는 spec에 적었다.

## spec과 달라진 점
- 머리글 줄바꿈: 링크는 제품 이름 옆에 남고 이메일·로그아웃이 아래 줄로 내려간다(T5, spec 수정).
- 새로 고침은 늘 켜 둔다. 불러오는 중에 누르면 진행 중인 요청을 취소하고 다시 보낸다(T4, spec 수정).
- "이번 달"은 화면을 열 때와 새로 고침 때 정한다(T4, spec 수정).
- 틀린 `month`는 주소에서 `month`만 지운다. 다른 쿼리는 남긴다(T4, spec 수정).

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙(Page → Hook → Lib / Data)과 `ErrorCode` 에러 표현 준수. 새 `ErrorCode` 없음
- [x] spec의 화면 상태·에러 케이스를 브라우저에서 확인(T7, 43/43). 예외: Safari, 30자 이름의 360px, 화면을 연 채 달이 바뀌는 순간은 미확인
- [x] `npm run typecheck`, `npm test`(718개), `npm run build` 통과
- [x] `npm run preview` 확인(조각 분리 포함), 360px·데스크톱 레이아웃, 브라우저 콘솔에 에러·경고 없음
- [x] README 화면 표, `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 새 의존성: `recharts ^3.11.3`, `react-is ^19.3.1`(recharts peer). 8 배포에서 CSP를 정할 때 recharts의 인라인 `style`(React가 CSSOM으로 넣음)을 확인한다(spec 넘김 규칙).

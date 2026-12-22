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

## spec과 달라진 점
- 머리글 줄바꿈: 링크는 제품 이름 옆에 남고 이메일·로그아웃이 아래 줄로 내려간다(T5, spec 수정).
- 새로 고침은 늘 켜 둔다. 불러오는 중에 누르면 진행 중인 요청을 취소하고 다시 보낸다(T4, spec 수정).
- "이번 달"은 화면을 열 때와 새로 고침 때 정한다(T4, spec 수정).
- 틀린 `month`는 주소에서 `month`만 지운다. 다른 쿼리는 남긴다(T4, spec 수정).

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙(Page → Hook → Lib / Data)과 `ErrorCode` 에러 표현 준수
- [ ] spec의 화면 상태·에러 케이스를 브라우저에서 확인(T7)
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔에 에러·경고 없음
- [ ] README 화면 표, `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모

# TASK: ui-usage

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (병렬) T3, T5
4. (순차) T4
5. (순차) T6
6. (순차) T7
7. (순차) T8

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- data가 lib의 `daysInMonth`·`parseMonth`를 쓰므로 스택 기본 순서와 달리 lib(T2)이 data(T3)보다 먼저다. 새 `ErrorCode`가 없어 에러 항목 작업은 없다.

## 작업
- [x] T1 [ui-usage] types: `types/usage.ts`(`UsageMonth`, `UsageAmount`, `UsageDay`, `UsageWorkspace`, `UsageReport`). 타입만이라 테스트 파일은 없다 — 선행: 없음
- [x] T2 [ui-usage] lib 순수 로직 + 테스트: `usageMonth.ts`(형식 검사: `2026-1`·`2026-13`·`0000-01`·빈 값·비ASCII 숫자는 null, 윤년 2월 28·29일, 30·31일 달, `addMonths`의 연 넘김과 `0001-01`·`9999-12` 경계, `currentUtcMonth`의 UTC 달 마지막 날 23:59와 다음 날 00:00), `usageFormat.ts`(금액 쉼표와 소수 두 자리, `0.00`, 큰 정수 부분, 시간 내림·"1분 미만"·"0분"·"N시간", 기간 같은 날·다른 날, 툴팁 문구, 축 눈금 두 함수, `hasUsage`), `usageReducer.ts`(시작·성공·실패 전이, 새 시작이 이전 값을 지움, 다른 키의 결과 무시, `selectUsageView`가 키가 다르면 `loading`) — 선행: T1
- [x] T3 [ui-usage] data 접근 + 테스트: `usageRepository.ts`의 `getUsage`(쿼리 있음·없음, SPEC "응답 검사" 표의 행마다(`total.usage_ms` 합 불일치 포함) 틀린 응답 → `UNKNOWN_ERROR`, 요청 `month`와 응답 `month`가 다름, 더 있는 필드 무시, 401·네트워크는 `apiClient` 그대로). 테스트 `data/usageRepository.test.ts` — 선행: T2
- [x] T4 [ui-usage] 흐름 hook + 테스트: `useUsage.ts`(URL `month` 없음·정상·틀림·이번 달 뒤(`replace`, 요청은 한 번), 반복 `?month=bad&month=2026-11`은 마지막 값, URL이 바뀐 첫 렌더에 옛 값을 내지 않음, 이전·다음 이동(`push`)과 버튼 켜짐, 연타·뒤로 가기 때 옛 요청 abort와 결과 버림, 새로 고침·다시 시도, 세션 없음·401, 언마운트 abort). 테스트 `hooks/useUsage.test.ts`(`MemoryRouter` 감싸기, repository `vi.mock`, `vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`로 Date만 바꿔 `waitFor`와 부딪히지 않게) — 선행: T3
- [x] T5 [ui-usage] components: `npm install recharts react-is`, `AppHeader`의 `NavLink` 두 개와 스타일, `UsageMonthNav`(세 상태 공통, 제목 `tabIndex=-1`, 늘 그린 status 읽기, 버튼, 다음 달이 꺼질 때 초점 옮기기), `UsageSummary`, `UsageDailyChart`(`aria-hidden`, `accessibilityLayer` 끔, 툴팁 `formatDayTooltip`), `UsageDailyTable`, `UsageWorkspaceTable`, `UsageTable.module.css`. `src/test/setup.ts`에 `ResizeObserver` 최소 대체. 테스트 `components/UsageMonthNav.test.tsx`(초점 옮기기), 나머지 표시는 T6 page 테스트에서 본다. `ConsoleLayoutPage.test.tsx`에 링크와 `aria-current` 행 — 선행: T2
- [x] T6 [ui-usage] page 연결 + 테스트: `pages/UsagePage.tsx`·`.module.css`(상태별 조립, 빈 달 안내, `default export`), `App.tsx`의 `/usage` `lazy` + `Suspense`. 테스트 `pages/UsagePage.test.tsx`(hook을 `vi.mock`: 불러오는 중, 실패와 다시 시도(뒤 초점이 달 제목), 실패 상태의 달 이동, 표시의 합계·표·기간·금액 문자열 그대로, 빈 달), `App.test.tsx`에 `/usage` 진입(지연 로딩 뒤 보임)과 머리글 링크 이동 — 선행: T4, T5
- [x] T7 [ui-usage] 브라우저 확인(`npm run dev` + 백엔드·operator·k3d): 실제 사용량이 있는 달의 합계·차트·표가 API 응답과 같음, 툴팁 문구, 이전·다음 달·뒤로 가기·새로고침·URL 직접 입력(틀린 값, 미래 달), 빈 달, 백엔드를 끈 채 열기(실패 → 다시 시도), 달 연타(Network에서 옛 요청 취소), 키보드만으로 조작과 초점 옮기기, 360px, 콘솔 에러·경고 없음, `npm run preview`와 빌드 출력에서 recharts가 사용량 조각에만 있음(첫 조각 크기 전후 비교). 데이터는 오늘 것은 실제 workspace를 몇 분 돌려 만들고, 지난달·여러 날·같은 이름 두 항목은 로컬 PostgreSQL `daily_usage`에 테스트 유저 행을 직접 넣는다(확인 뒤 지운다, SQL은 `implement.md`에 남긴다). 결과는 `implement.md` — 선행: T6
- [x] T8 [ui-usage] 문서: `README.md` 화면 표, `console/CLAUDE.md` 고유 모듈(PLAN "문서" 행), `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md`(체크, 현재 상태, 다음 8 배포), `implement.md` 완료 체크리스트 — 선행: T7

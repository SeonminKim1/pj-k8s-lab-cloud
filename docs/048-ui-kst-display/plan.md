# PLAN: ui-kst-display

## 변경 파일
경로는 `console/` 기준이다.

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| lib | `src/lib/koreaTime.ts`(새) | `KOREA_TIME_ZONE = 'Asia/Seoul'`(콘솔에서 유일한 정의). `koreaParts(date)`: `Intl.DateTimeFormat('en-US', { timeZone, year, month, day, hour, minute, hourCycle: 'h23' })`의 `formatToParts`로 연·월·일·시·분 숫자. 포맷 객체는 모듈에서 한 번 만든다 |
| lib | `src/lib/dateFormat.ts` | `formatLocalDateTime`·`formatLocalDate` → `formatKoreaDateTime`·`formatKoreaDate`(`koreaParts`로). 상대 시각은 그대로 |
| lib | `src/lib/usageMonth.ts` | `currentUtcMonth` → `currentKoreaMonth`. `formatMonthTitle`에서 " (UTC)"를 뺀다 |
| lib | `src/lib/monthUsageSelection.ts` | 만든 날을 `formatKoreaDate(createdAt)`로 |
| lib | `src/lib/workspaceDetail.ts` | 바뀐 함수 이름 |
| hooks | `src/hooks/useUsage.ts`, `src/hooks/useWorkspaceTable.ts` | `currentKoreaMonth`. 주석의 UTC |
| components | `src/components/UsageSummary.tsx` | 안내에서 날짜 기준 문장을 지운다 |
| components | `src/components/WorkspaceTable.tsx` | "{M}월 사용" ⓘ 문장에서 "(UTC 기준)"을 지운다 |
| 주석 | `src/types/usage.ts`, `src/data/usageRepository.ts`, `src/lib/usageFormat.ts` | "UTC 달·날짜" → "한국 달·날짜" |
| 설정 | `vite.config.ts` | 맨 위에서 `process.env.TZ = 'UTC'`. npm 스크립트와 IDE 실행 모두 덮는다. 개발자 맥(KST)에서 우연히 통과하는 테스트를 막는다 |

- `Intl`의 `timeZone`이 시간대 이름을 직접 받으므로 +9시간 계산을 하지 않는다.
- `<time dateTime>`의 ISO(UTC)는 그대로 둔다.

## 데이터 변경
- 없음.

## 외부 의존성
- 없음(`Intl`은 브라우저·Node 내장).

## 테스트
| 대상 | 보는 것 |
|---|---|
| `koreaTime.test.ts`(새) | UTC 14:59 → 같은 날 23:59, 15:00 → 다음 날 00:00, 12/31 15:00 → 다음 해 1/1, 2월 말 |
| `dateFormat.test.ts` | 정확한 시각·30일 이상 날짜가 한국 시간. 기존 단언 중 실행 환경 시간대에 기대던 것을 한국 값으로 |
| `usageMonth.test.ts` | `currentKoreaMonth`(UTC 말일 15:00 → 다음 달), 달 제목에 "(UTC)" 없음 |
| `monthUsageSelection.test.ts` | UTC로는 전날이지만 한국으로는 그날 만든 workspace의 항목을 고른다(지금의 82~91행 단언은 반대로 바뀐다) |
| 기존 화면·hook 테스트 | `UsagePage.test.tsx`(달 제목·안내의 UTC), `WorkspaceListPage.test.tsx`(열 머리의 UTC 달), `WorkspaceTable.test.tsx`(ⓘ 문장), `useUsage.test.ts`(기본 달)를 한국 기준으로 고친다 |
| `UsageSummary`·`WorkspaceTable`·`UsageMonthNav` 화면 테스트 | 글자에 "UTC"가 없음 |
| 전체 | `npm test`(`TZ=UTC` 고정) |

## 리스크 / 확인할 것
- `TZ=UTC`로 바꾸면 지금 KST에 기대던 테스트가 드러날 수 있다. 그런 테스트는 한국 시간 결과를 단언하게 고친다(이 기능의 목적과 같다).
- 로컬 k3d에서 브라우저 시간대를 UTC로 둔 Chromium(`timezoneId: 'UTC'`)으로 목록·상세·사용량을 찍어, 한국 시간과 "UTC" 없음을 확인한다.

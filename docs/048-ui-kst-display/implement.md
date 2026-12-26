# IMPLEMENT: ui-kst-display

## 진행 기록
- ✔ T1 완료: `lib/koreaTime.ts`(`KOREA_TIME_ZONE`, `koreaParts`), `formatKoreaDateTime`·`formatKoreaDate`·`currentKoreaMonth`로 이름과 계산을 바꿈, `monthUsageSelection`·`workspaceDetail`, `vite.config.ts`의 `TZ=UTC`, 경계 단위 테스트.
- ✔ T2 완료: `useUsage`·`useWorkspaceTable`의 이번 달, 사용량 제목의 "(UTC)"와 안내 문장, 목록 ⓘ 문장, 주석의 UTC. `scripts/noUtcMention.test.ts`가 테스트 아닌 소스의 "UTC"를 막는다.
- ✔ T3 완료: `docs/getting-started.md` 화면 표, `console/CLAUDE.md`(`koreaTime.ts` 행, 이번 달 사용 선택), 로드맵, `docs/design-notes.md` 47·48, 로컬 k3d 화면 확인.

## 직접 확인 (로컬 k3d `k8s-lab-app`, Playwright Chromium, 체험 계정)
UTC 13:58:05에 만든 workspace 하나를 시간대만 바꾼 브라우저 셋으로 봤다.

| 브라우저 시간대 | 목록 만든 시각 툴팁 | 상세 만든 시각 | 사용량 제목 | "UTC" 글자 |
|---|---|---|---|---|
| UTC | 2026-12-26 22:58 | 2026-12-26 22:58 | 2026년 12월 | 없음 |
| Asia/Seoul | 2026-12-26 22:58 | 2026-12-26 22:58 | 2026년 12월 | 없음 |
| America/New_York | 2026-12-26 22:58 | 2026-12-26 22:58 | 2026년 12월 | 없음 |

- 확인 뒤 workspace는 지웠다(체험 계정은 1개 한도).

## spec과 달라진 점
- 없음.

## 완료 체크리스트
- [x] `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`(1515개) 통과
- [x] 레이어 규칙(시간대 계산은 `lib/`의 순수 함수)
- [x] 브라우저에서 목록·상세·사용량 확인(위 표)
- [x] 틀려진 문서를 고침: `docs/getting-started.md`, `console/CLAUDE.md`, 로드맵, design-notes
- [x] task.md 체크리스트 모두 완료

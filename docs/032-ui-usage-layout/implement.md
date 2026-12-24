# IMPLEMENT: ui-usage-layout

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 달 이동 줄을 "월 사용량" 영역 머리로 옮기고 테스트를 맞춘다.
- ✔ T1 완료 — `UsagePage`(월 사용량 `section`, 다시 시도 초점 `h2`)·CSS, `UsageSummary`·`UsageWorkspaceTable` 제목 `h3`, `QuotaOverview` 제목 20px, `UsageMonthNav` 주석. `UsagePage.test.tsx` 15개 통과(새 5개). 옛 배치로 되돌리면 8개가 실패함을 확인. 확인 명령 5개 통과(테스트 1,238개).
- ■ 1단계 완료 — 다음: 2단계 T2 (브라우저 확인과 문서)
- ▶ 2단계 (순차) T2 시작 — 실제 API에 붙여 배치·초점·탭 순서를 보고 문서를 맞춘다.
- ✔ T2 완료 — 아래 "브라우저 확인". 문서 6개 고침(완료 체크리스트).

## 브라우저 확인
`npm run dev` + 로컬 k3d 앱 API(`kubectl port-forward svc/api 8000`), 새로 가입한 유저. 데이터 있는 달은 `usageResponseExample`과 같은 응답으로, 실패는 500으로 바꿔 끼웠다(Playwright `route`).

| 확인 | 결과 |
|---|---|
| 1280px 표시 | 페이지 머리에는 "사용량"만 있다. 쿼터 카드 3장 아래 "월 사용량" 머리 오른쪽에 "2026년 2월 (UTC)"과 이전 달·다음 달·새로 고침이 있다. 제목 크기 24 → 20 → 16 단계가 보인다 |
| 360px 표시 | 머리가 "월 사용량" / 달 제목 / 버튼 세 줄로 접힌다. 가로 넘침 0px |
| 실패 | 머리 아래 에러 알림과 "다시 시도". 누르면 초점이 `H2 월 사용량`으로 간다 |
| 탭 순서(이번 달, 빈 달) | `h1` 다음: 이전 달 → 새로 고침(다음 달은 꺼짐) |
| `main` 안 "월 사용량" 밖 버튼 | 없음(쿼터가 정상일 때) |
| 브라우저 콘솔 | 막 가입한 계정의 쿼터 400(`tenant_not_ready`, 029 상태 `notReady`)과 일부러 만든 500만 있다. 그 밖의 에러·경고 없음 |
| `npm run preview` | 같은 확인을 빌드 결과에서 다시 돌려 같은 결과 |
| `npm run e2e` | 이번 코드로 `deploy/install.sh local` 뒤 2개 통과. 배포 직후 첫 실행은 API가 아직 응답하지 않아 가입에서 실패했다("서버에 연결하지 못했어요"). 다시 돌려 통과 |

- 스크린샷: 세션 임시 폴더(1280-empty, 1280-ready, 360-ready, 1280-error). 저장소에는 넣지 않는다(029와 같다).

## web-design-guidelines 점검
바뀐 파일: `UsagePage.tsx`·`.module.css`, `UsageSummary.tsx`, `UsageWorkspaceTable.tsx`, `QuotaOverview.module.css`.
- 제목 단계 h1 → h2 → h3로 건너뛰는 단계 없음. 건너뛰기 링크는 레이아웃에 있다.
- `.title:focus { outline: none }`은 `:focus-visible` 테두리가 대신한다(쿼터 영역과 같은 방식).
- 고치지 않은 것: 제목의 `text-wrap: balance`(두 단어 제목이라 줄바꿈 과부하가 없다), `scroll-margin-top`(제목은 링크 대상이 아니다. 다시 시도 뒤 초점은 바로 위 `h2`라 상단바에 가리지 않는다).

## 리뷰 반영
- `/code-review`(nit 1건): "다시 시도" 뒤 `h2` 초점에 `preventScroll: true`를 붙였다. 목록·상세의 제목 초점과 같은 규칙이다. 같은 종류 지적이 020 리뷰에도 있었다.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수(page가 조립만, 새 에러 없음)
- [x] spec의 화면 상태·사용자 동작을 브라우저에서 확인 (`npm run dev`)
- [x] `npm run typecheck`·`npm test`·`npm run build` 통과
- [x] `npm run preview`, 360px·1280px, 브라우저 콘솔 에러 없음, web-design-guidelines 점검
- [x] 이번 변경으로 틀려진 문서를 고침 (고친 문서: `docs/023-ui-usage/spec.md`, `docs/025-ui-console-layout/spec.md`, `docs/029-ui-quota/spec.md`, `docs/ui-design.md`, `docs/getting-started.md` 화면 표, `docs/design-notes.md` 34.1·한눈에 보기, `docs/roadmap.md`. `console/CLAUDE.md` 고유 모듈은 바뀐 것 없음)
- [x] task.md 체크리스트 모두 완료

## 메모
- `deploy/install.sh local` 직후 바로 `npm run e2e`를 돌리면 API가 아직 준비되지 않아 첫 테스트가 실패할 수 있다(rollout은 끝났지만 연결 실패). 이번 기능과 무관해 고치지 않았다.

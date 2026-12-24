# IMPLEMENT: ui-workspace-list-tools

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 정렬·크기 거르기 규칙 | 완료 | lib 테스트(각 열 오름·내림, 같은 값 잇기, 상태 순위 표, 요금 값, `nextSort` 전이, URL 값 왕복·틀린 값, 크기 선택지 순서, 크기 거르기). lint·format·typecheck·`npm test`·build 통과 |
| T3 버튼 자리가 바뀌면 메뉴 닫기 | 완료 | `ActionMenu` 테스트 4(자리 바뀜 → 닫고 버튼으로 초점, 1px 미만 그대로, 메뉴 밖 초점은 그대로, 닫힌 동안 재지 않음). `getBoundingClientRect`를 흉내 내고 실제 rAF를 기다린다 |
| T2 조건 hook에 정렬·크기 | 완료 | hook 테스트 14(정렬 6, 크기 8). "고른 값은 판정 안 함"을 빼면 실패함을 확인. `npm test`(1421) |
| T4 표 머리 정렬 | 완료 | 컴포넌트 테스트 4(버튼이 붙는 머리, `aria-sort` 위치, 클릭·Enter·Space), 화면 테스트 4(상태 정렬·`aria-sort`·URL·초점, URL 정렬 + 검색, 요금 내림, 행이 옮겨져도 초점이 남음). `npm test`(1429) |
| T5 크기 필터·조건 지우기 | 완료 | 컴포넌트 테스트 4, 화면 테스트 6. 로컬 k3d(테스트 계정, workspace 둘)에서 세 브라우저 확인(아래). `npm test`(1437) |
| T6 E2E와 문서 | 완료 | 가짜 목록을 실패 행이 뒤에 오게 바꾸고 상태 머리 정렬 단계를 더했다. `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(리뷰 반영 뒤에도 다시 배포해 2 passed) |

### 세 브라우저 확인 (T5)
API로 workspace를 중지·시작해 실제 폴링으로 행 순서를 바꿨다.

| 확인 | Chromium | WebKit | Firefox |
|---|---|---|---|
| 360·1280px 가로 넘침 | 0 | 0 | 0 |
| 옮겨진 행의 이름 링크 초점 | 남음 | 남음 | 남음 |
| 옮길 때 `focusout` | 1번(잃었다가 React가 되돌림) | 0번 | 0번 |
| `⋯` 메뉴 열고 2초 | 열림 유지 | 열림 유지 | 열림 유지 |
| 행이 움직이면 메뉴 | 닫히고 버튼으로 초점 | 같음 | 같음 |

## spec과 달라진 점
- **초점 지키기 코드 없음(T4)**: React 19가 커밋 뒤 초점을 되돌려 코드를 두지 않았다. SPEC "폴링과 정렬"을 고쳤다(plan.md "변경").
- **크기 값 재판정(코드 리뷰)**: 틀려서 지운 값이 같은 화면에서 링크로 다시 들어오면 다시 판정해 지운다. 맞다고 판정한 값만 다시 보지 않는다. SPEC "크기 값 검증"을 고쳤다.
- **정렬 머리는 `<button>` 직접(코드 리뷰)**: 공통 `Button` 규칙의 예외로 `console/CLAUDE.md`에 적었다.
- 결과 0개 안내의 "조건 지우기"를 없애 026 SPEC도 고쳤다(SPEC에서 정한 대로).

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙(lib 규칙 → hook이 URL·Context를 묶음 → 컴포넌트는 그리기만)·에러 표현(새 `ErrorCode` 없음) 준수
- [x] SPEC 화면 상태를 브라우저에서 확인(정렬, 크기 필터, 조건 지우기, 결과 0개, 폴링 중 순서 바뀜, 360·1280px)
- [x] `npm run typecheck`·`npm test`(1438)·`npm run build` 통과. 규칙마다 테스트 있음
- [x] 스택 추가 완료 항목: `npm run preview` 빌드 결과(이미 떠 있던 4199의 preview에 다시 빌드한 `dist`. 모르는 `size` 지움, `sort=-name` 적용, 콘솔 에러 없음), 360px·데스크톱 레이아웃, 브라우저 콘솔 에러 없음(Firefox의 Pretendard 글꼴 경고만, 기존), web-design-guidelines 점검(아래)
- [x] 틀려진 문서 고침: 026·037 SPEC, `docs/ui-design.md`, `console/CLAUDE.md` 고유 모듈, `docs/getting-started.md` 화면 표, `docs/design-notes.md` 39절·한눈에 보기, `docs/roadmap.md`
- [x] task.md 체크리스트 모두 완료

## web-design-guidelines 점검
- 고치지 않은 지적: 정렬 버튼은 글자와 화살표만 감싸 눌리는 영역이 머리 칸보다 작다. SPEC "표 머리"에서 정한 모양이다.
- 그 밖(정렬 버튼 hover·`:focus-visible`, 장식 화살표 `aria-hidden`, 크기 select의 숨긴 라벨·배경·글자색)은 지적 없음.

## 메모
- 로컬 k3d에 확인용 테스트 계정(`shot-…@example.com`)과 중지한 workspace 둘이 남아 있다.
- 실기기 화면 읽기 프로그램으로 `aria-sort` 읽기는 확인하지 않았다(SPEC에서 받아들임).

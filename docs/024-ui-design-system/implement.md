# IMPLEMENT: ui-design-system

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 글꼴 설치, 디자인 값 파일, 전역 기본값
- ✔ T1 완료 — `pretendard` 1.3.9 설치, `src/styles/tokens.css`, `main.tsx`(글꼴 → tokens → index → App 순서), `index.css`(`body` 14px·글꼴·색, 폼 요소 글꼴 상속). 확인 명령 통과(테스트 721개). 빌드: 첫 조각 JS 297.61kB → 297.60kB(그대로), 첫 CSS 8.25kB(gzip 2.17kB) → 57.55kB(gzip 17.67kB, 늘어난 것은 대부분 `@font-face` 92개), woff2 92개가 `dist/assets`에 들어감(브라우저는 쓴 글자의 묶음만 받는다, T7에서 확인)
- ▶ 2단계 (순차) T2 시작 — 공통 컴포넌트
- ✔ T2 완료 — 새 `Button`(종류 4·크기 2·`block`, 꺼짐은 `:disabled`·`[aria-disabled]` 한 선택자, `:focus-visible` 테두리)·`BrandMark`(인라인 SVG, `aria-hidden`)와 테스트 `Button.test.tsx`(5개)·`StatusBadge.test.tsx`(상태 8개). `SubmitButton`은 `Button` `primary` `block`을 감싸고 자체 CSS를 지웠다. `StatusBadge`에 앞 표시(점 또는 도는 표시, 움직임 줄이기에서 멈춤), `TextField` 16px·40px·초점 테두리. 확인 명령 통과(테스트 734개), 기존 테스트 파일 수정 없음. 리뷰 반영: 위험 버튼 테두리를 옅은 분홍(흰 위 대비 1.6)에서 `--color-danger`로 바꾸고 `--color-danger-line`을 지웠다
- ▶ 3단계 (병렬, 하나씩) T3 시작 — 로그인·공통 틀
- ✔ T3 완료 — `AuthLayout`(브랜드 표시, 카드 그림자), `authPage`(링크 브랜드 색), `AppHeader`(브랜드 표시, 버튼 2개 `ghost` `sm`, 지금 화면 링크는 브랜드 색·굵기 800·머리글 구분선에 닿는 아래 2px 선), `ConsoleLayoutPage`, `NoticeBar`(닫기 `ghost` `sm`, info·error 색), `FormAlert`, `ErrorBoundary`("다시 시도" `primary`, 가운데 정렬용 새 `ErrorBoundary.module.css`). 확인 명령 통과(테스트 734개), 기존 테스트 수정 없음. 가짜 API(Playwright route)로 목록·로그인·가입을 1280px·360px에서 찍었다. 리뷰 반영: 360px에서 머리글이 3줄이 되던 것(좌우 여백 24px)을 400px 이하에서 여백 16px로 줄여 023의 2줄 규칙으로 되돌렸다
- ▶ T4 시작 — 목록·만들기
- ✔ T4 완료 — `WorkspaceCard`(버튼을 `Button`으로: 열기 `primary`, 중지·시작 `secondary`, 삭제 `danger`, 모두 `sm`. 카드 높이를 줄에 맞추고 버튼 줄을 아래에 붙임, 만든 시각 숫자 폭), `WorkspaceListPage`(만들기 `primary`, 다시 시도 `secondary`, 제목 24px), `WorkspaceCreateDialog`(닫기 `ghost` `sm`, 취소·크기 다시 시도 `secondary`, 라디오 카드: 고르면 브랜드 테두리·옅은 배경, 라디오 점 `accent-color`, 가격 굵게·숫자 폭, 뒤 배경·그림자). 확인 명령 통과(테스트 734개), 기존 테스트 수정 없음. 가짜 API로 목록·대화상자를 1280px·360px에서 찍었다. 리뷰 반영: 닫기(×)를 32×32 정사각형으로 맞췄다
- T4 추가(유저 요청: 카드 정렬과 모양 개선) — 크기·만든 시각을 항목마다 한 줄·이름 칸 폭 고정으로 바꿔 카드끼리 값 위치를 맞춤(전에는 카드 폭에 따라 한 줄·두 줄이 섞였다), 실패 사유를 빨간 상자로, 버튼 줄을 구분선 아래·같은 폭으로, 이름이 길면 배지는 첫 줄에, 실행 중 카드에 브랜드 테두리와 왼쪽 선. spec.md "화면별 바뀌는 모양"의 목록 행 갱신. 테스트 734개 통과
- T4 추가(유저 요청: 대화상자도 같은 방향으로) — 크기 선택지 안을 grid로 바꿔 이름·사양은 왼쪽, 가격은 오른쪽 끝에 맞춤(전에는 한 줄에 흘러 선택지마다 가격 위치가 달랐다). DOM 순서는 그대로라 라디오 접근 이름이 같다. 과금 안내를 옅은 상자로, 취소·만들기 줄 위에 구분선. spec.md 대화상자 행 갱신. 1280px·360px 스크린샷 확인, 테스트 734개 통과
- ▶ T5 시작 — 사용량
- ✔ T5 완료 — `UsageMonthNav`(버튼 3개 `Button` `secondary` `sm`, 제목 24px), `UsageDailyChart`(색 props 3곳 삭제, `:global(.recharts-…)` 선택자로 막대·격자·hover·축 색, 흰 카드), `UsageSummary`(숫자 24px·숫자 폭, 금액 브랜드 색), `UsageTable`(흰 카드 표, 머리 `bg-muted`, 400px 이하 칸 여백 줄임), `UsagePage`(다시 시도 `Button`). 사용량 화면에 `aria-hidden` 추가 없음. 확인 명령 통과(테스트 734개), 기존 테스트 수정 없음. 가짜 API로 1280px·360px 확인. 리뷰 반영: hover 배경의 회색 테두리 없앰(`stroke: none`), 표 머리 배경이 둥근 모서리 밖으로 나오지 않게 모퉁이 칸을 둥글게. 유저 요청: 표 머리가 페이지 배경과 같은 색이라 `bg-muted`로
- ▶ T6 시작 — 색 검사
- ✔ T6 완료 — `scripts/noHardcodedColors.test.ts`. 테스트 환경이 jsdom이라 `import.meta.url`이 file URL이 아니어서 `import.meta.dirname`으로 `src/`를 찾는다. 주석은 지우고 검사한다. 이름 색은 CSS 선언의 값 자리에서만, 앞뒤가 이름 글자·`-`가 아닐 때만 찾는다(`white-space`, `var(--color-red)`, class 이름 `.white`·`:hover .green` 제외). 색 함수는 `rgb`·`hsl` 외에 `hwb`·`lab`·`lch`·`oklab`·`oklch`·`color(`도 막는다. 일부러 넣어 실패 확인: `UsagePage.module.css`의 `#fff`·`white`, `UsagePage.tsx`의 `#fff`, 빈 `.module.css` — 각각 파일과 값을 보이며 실패, 되돌린 뒤 통과. 확인 명령 통과(테스트 737개). 리뷰 반영: 선택자 안 class 이름(`:hover .green`)을 이름 색으로 잡지 않게. 리뷰의 나머지 nit(TSX 이름 색, `.ts` 파일, 문자열 안 `/*`·`//`, `#add` 같은 16진수 모양 id)은 지금 코드에 해당하는 곳이 없고 계획 범위라 두었다
- ▶ T7 시작 — 브라우저 확인
- ✔ T7 완료 — 아래 "브라우저 확인". 찾아서 고친 것: 지금 화면 메뉴에 마우스를 올리면 브랜드 색이 글자색으로 바뀌었다(`AppHeader.module.css`의 hover를 지금 화면이 아닌 링크에만). 확인 명령 통과(테스트 737개)
- /code-review(유저 실행) 반영 — 색 검사: `.ts`도 읽고, TSX의 색 속성·style 값(`fill="white"`, `color: 'red'`)에서 이름 색을 찾음, CSS는 `/* */`만 지워 `url(//…)` 뒤의 색을 놓치지 않음, 16진수는 3·4·6·8자만. `Button`에 `flex-shrink: 0`(만들기·알림 닫기 버튼이 줄어 여백이 눌리지 않게). `AppHeader` 주석에 좁은 화면에서 밑줄이 첫 줄 탭 밑줄로 남는 것이 의도임을 적음. 빈 표의 이중선 지적은 해당 없음(사용량이 없으면 표 대신 안내 문구). 확인 명령 통과(테스트 737개), 360px 목록에서 카드 버튼 같은 폭 유지 확인
- ▶ T8 시작 — 문서
- ✔ T8 완료 — `console/CLAUDE.md` 고유 모듈(새 행 `tokens.css`·`Button`·색 검사, `AppHeader` 행 고침), `docs/design-notes.md` 26.1·26.2와 "한눈에 보기", `docs/roadmap.md` 체크

## spec과 달라진 점
- 목록 카드의 배치를 SPEC보다 더 바꿨다(유저 요청, spec.md 목록 행 반영). 요소 순서와 동작은 그대로다.
- 디자인 값에 `--color-text-on-brand`(채운 버튼 글자)와 `--focus-ring-offset`을 더하고 그림자 값을 적었다(spec.md 반영).
- 위험 버튼 테두리는 `--color-danger`다(UI 요소 3:1). 쓰는 곳이 없어진 `--color-danger-line`은 지웠다(spec.md 반영).
- 폼 요소(`button`·`input`·`select`·`textarea`)가 본문 글꼴을 상속하게 `index.css`에 한 규칙을 더했다. 브라우저 기본값은 폼 요소에 시스템 글꼴을 쓴다.

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙 준수(components는 표시만), 새 `ErrorCode` 없음
- [x] SPEC의 화면별 모양을 브라우저에서 확인(T7)
- [x] `npm run typecheck`, `npm test`, `npm run build` 통과, 기존 테스트 파일 수정 없음
- [x] `npm run preview` 확인, 360px·데스크톱, 브라우저 콘솔 에러·경고 없음
- [x] `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신(README 화면 표는 새 화면이 없어 그대로)
- [x] task.md 체크리스트 모두 완료

## 메모
- 대화상자 닫기(×)는 `className`으로 Button의 크기(폭·높이·안쪽 여백·글자 크기)를 덮는 유일한 예외다. `.head .close`로 우선순위를 높여 CSS 묶음 순서에 기대지 않는다. 같은 경우가 또 생기면 Button에 아이콘 전용 크기를 둔다.
- 알림 닫기 버튼은 `ghost`라 글자색이 알림 문구 색이 아니라 `--color-text-sub`다(두 알림 배경 위 대비 약 4.6). SPEC은 종류만 정해 그대로 둔다.
- T1 뒤 T2 전까지 입력칸 글자가 14px이다(`TextField`가 `font: inherit`). T2에서 16px로 정한다.

## 브라우저 확인

헤드리스 Chromium(앞 기능과 같은 방식)으로 `npm run dev`와 실제 백엔드·operator·k3d·로컬 PostgreSQL을 확인했다. 스크립트와 스크린숏은 저장소 밖(`/tmp/shots/t7/`의 `t7.mjs`·`t7b.mjs`·`t7c.mjs`, `01`~`12-*.png`)에 두었다. 사용량 차트·표는 새 유저라 값이 없어, T5에서 가짜 API로 찍은 화면으로 확인했다.

| 확인 | 결과 |
|---|---|
| 가입 빈 제출 | 이메일 칸 빨간 테두리와 에러 문구 |
| 로그인 실패(360px) | 빨간 알림 상자, 초점은 비밀번호 칸(브랜드 초점 테두리) |
| 목록 | 빈 목록 → 준비 중 → 실행 중(브랜드 테두리·왼쪽 선) → 중지 중(회전 표시, 열기 꺼짐) → 중지됨. 버튼 종류는 SPEC 표대로 |
| 만들기 대화상자 | 잘못된 이름(`Bad_Name`)이면 서버 400 문구와 빨간 테두리, 크기 선택 카드, 정상 이름으로 만들어짐 |
| 키보드 | Tab으로 카드 버튼에 브랜드 초점 테두리 |
| 움직임 줄이기 | 중지 중 배지의 회전 애니메이션이 `reduce`에서 `none` |
| 360px | 목록·대화상자·사용량·로그인이 가로 스크롤 없이 보임 |
| 콘솔 | 에러·경고 없음(의도한 400 잘못된 이름, 401 틀린 비밀번호 요청 로그만) |
| `npm run preview` | 로그인 화면에서 woff2 4개, 목록·사용량까지 10개(빌드의 92개 중 쓰는 글자만). 콘솔 에러 없음 |
| 빌드 크기 | 첫 JS 298.47kB(gzip 94.94kB, T1 전과 같음), 첫 CSS 61.14kB(gzip 18.18kB, 대부분 `@font-face`) |


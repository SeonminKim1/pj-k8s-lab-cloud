# IMPLEMENT: ui-console-polish

## 진행 기록
- ▶ 1단계 (병렬) T1, T3, T4 시작: 계정 메뉴의 바탕인 공통 컴포넌트부터, 확인은 T1 → T3 → T4 순서로 하나씩 받는다.
- ✔ T1 완료: `Button` 크기 `icon`(36px), `ActionMenu`의 `trigger`·`buttonSize`·`header`·`describedBy`·`className`. 위치 상자를 `role="menu"` 바깥으로 옮겼다. 기존 위치 테스트는 바깥 상자 기준으로 고쳤고 새 테스트 4개를 더했다. `npm test` 1270개 통과.
- ✔ T3 완료: 본문 왼쪽 정렬·최대 1280px, 상태 필터 기본 모양 끄기(감싼 상자 + 화살표 SVG). 고치기 전·후를 Chromium·WebKit 1440px·360px, Chromium 1920px로 찍어 확인했다. `npm test` 1270개 통과(모양만 바뀌어 테스트는 그대로).
- ✔ T4 완료: `SizeTag`(목록 크기 칸, 상세 개요), 열기 버튼 "JupyterLab 열기 ↗"(이름 "`{name}` JupyterLab 열기, 새 탭"). 단위·화면 테스트와 E2E `smoke.spec.ts`의 버튼 이름을 고쳤다. "열기 버튼 없음"을 정규식(`/lab1 열기/`)으로 보던 테스트는 새 이름에 맞지 않아 거짓으로 통과하게 되므로 함께 고쳤다. `npm test` 1270개 통과, 목록 1440px·360px와 상세를 찍어 확인.
- ■ 1단계 완료: 다음 2단계 T2(상단바 계정 메뉴).
- ▶ 2단계 T2 시작: 계정을 사이드바에서 상단바 메뉴로 옮긴다.
- ✔ T2 완료: `AppTopBar` 계정 메뉴(사람 아이콘, 상태별 머리·항목, 숨긴 설명 글자), `AppSidebar` 계정 줄 제거, `useConsoleLayout.showUsage`, `ConsoleLayoutPage` 연결. 테스트는 상단바 6개·레이아웃 3개로 바꾸고 사이드바는 "계정 없음" 하나로 줄였다. `npm test` 1275개 통과. 1440px Chromium, 360px Chromium·WebKit에서 메뉴를 열어 찍어 확인.
- ■ 2단계 완료: 다음 3단계 T5(확인과 문서).
- ▶ 3단계 T5 시작: 로컬 앱에 지금 코드를 올려 E2E를 돌리고 완료 항목과 문서를 맞춘다.
- ✔ T5 완료: `deploy/install.sh local` 뒤 `npm run e2e` 2개 통과(연기 31초, 겹침 360px·1280px). 빌드 결과(preview)와 개발 서버에서 목록·상세 → 계정 메뉴 "사용량 보기"를 돌며 브라우저 콘솔을 모았다. 가입 직후 `GET /quota` 400(`tenant_not_ready`, 화면은 준비 중으로 처리) 말고 에러·경고 없음. web-design-guidelines 점검(아래 메모). 문서: 025·026·027 SPEC, `docs/ui-design.md`, `console/CLAUDE.md` 모듈 표, `docs/getting-started.md` 화면 표, `docs/design-notes.md` 36, `docs/roadmap.md`.

## 변경: 2026-12-25 코드 리뷰 반영
`/code-review`(브랜치 전체) 지적 3건(모두 nit)을 모두 반영했다.

| 지적 | 반영 |
|---|---|
| `/usage`에서 계정 메뉴 "사용량 보기"를 고르면 같은 기록이 하나 더 쌓여 뒤로 가기가 같은 화면에 머문다(사이드바 `<Link>`는 같은 위치면 `replace`) | `showUsage`가 지금 위치가 쿼리 없는 `/usage`면 `replace`. 레이아웃 hook 테스트 3개(다른 화면, 이미 `/usage`, 지난 달) |
| 메뉴 머리(이메일)를 누르면 메뉴는 열린 채 초점이 body로 떨어져 Esc·화살표가 듣지 않는다 | 머리의 `mousedown` 기본 동작을 막아 초점을 항목에 둔다. `ActionMenu` 테스트에 초점·Esc 확인을 더함 |
| 사이드바 CSS 주석의 "계정", `ActionMenu` 위치 주석의 "표의 마지막 열" 전제가 낡음 | 두 주석을 고쳤다 |

- 두 수정을 잠시 되돌리면 새 테스트가 각각 실패하는 것을 확인했다. `npm test` 1278개 통과.
- 같은 종류의 지적(동작은 같다고 적고 브라우저 기본 동작 차이를 놓침)은 앞선 기능에서 나오지 않아 규칙을 더하지 않는다.

## spec과 달라진 점
- 상단바 "금액과 계정 버튼 사이는 `--space-2`" → "다른 요소 사이와 같은 간격"으로 고쳤다. 상단바는 이미 요소 사이 간격을 한 값으로 두고(넓은 화면 12px, 400px 이하 8px) 이 사이만 따로 두면 규칙이 하나 늘어난다.
- 리뷰 반영: 계정 메뉴 "사용량 보기"는 이미 `/usage`면 `replace`, 머리를 눌러도 초점이 항목에 남는다(SPEC "사용자 동작"에 더함).

## 메모
- `Button` 주석의 "안에 `aria-hidden` 요소를 두지 않는다"는 사용량 화면에만 해당하는 규칙이다(024 SPEC "사용량 화면의 장식", 025 SPEC). 계정 버튼과 열기 버튼의 아이콘·`↗`를 쓰려면 이 범위를 밝혀야 해서 주석을 고쳤다.
- 상태 필터가 잘려 보인 원인: WebKit(Safari)은 기본 모양의 select에 준 높이·여백을 무시하고 macOS 작은 컨트롤로 그린다. 40px 검색칸 옆에서 작게 잘린 것처럼 보였다. Chromium도 화살표·높이가 검색칸과 달랐다. `appearance: none`으로 두 브라우저 모두 검색칸과 같은 모양이 됐다.
- web-design-guidelines 점검(바뀐 화면 파일)에서 고치지 않은 지적:
  - "이동은 `<a>`/`<Link>`": 계정 메뉴 "사용량 보기"는 버튼 항목이다. `ActionMenu` 항목 종류를 하나로 두려는 결정이고(PLAN "결정"), 같은 이동은 사이드바의 링크로도 할 수 있다.
  - "브랜드 이름에 `translate="no"`": "JupyterLab"에 붙이지 않았다. 콘솔 전체에 아직 쓰지 않는 규칙이라 이 기능에서만 더하지 않는다.
- 로컬 확인용으로 로컬 k3d 앱에 `shot-…@example.com` 계정 몇 개를 가입시켰다(workspace 없음).

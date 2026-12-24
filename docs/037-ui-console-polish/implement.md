# IMPLEMENT: ui-console-polish

## 진행 기록
- ▶ 1단계 (병렬) T1, T3, T4 시작: 계정 메뉴의 바탕인 공통 컴포넌트부터, 확인은 T1 → T3 → T4 순서로 하나씩 받는다.
- ✔ T1 완료: `Button` 크기 `icon`(36px), `ActionMenu`의 `trigger`·`buttonSize`·`header`·`describedBy`·`className`. 위치 상자를 `role="menu"` 바깥으로 옮겼다. 기존 위치 테스트는 바깥 상자 기준으로 고쳤고 새 테스트 4개를 더했다. `npm test` 1270개 통과.
- ✔ T3 완료: 본문 왼쪽 정렬·최대 1280px, 상태 필터 기본 모양 끄기(감싼 상자 + 화살표 SVG). 고치기 전·후를 Chromium·WebKit 1440px·360px, Chromium 1920px로 찍어 확인했다. `npm test` 1270개 통과(모양만 바뀌어 테스트는 그대로).

## spec과 달라진 점
- 없음.

## 메모
- `Button` 주석의 "안에 `aria-hidden` 요소를 두지 않는다"는 사용량 화면에만 해당하는 규칙이다(024 SPEC "사용량 화면의 장식", 025 SPEC). 계정 버튼과 열기 버튼의 아이콘·`↗`를 쓰려면 이 범위를 밝혀야 해서 주석을 고쳤다.
- 상태 필터가 잘려 보인 원인: WebKit(Safari)은 기본 모양의 select에 준 높이·여백을 무시하고 macOS 작은 컨트롤로 그린다. 40px 검색칸 옆에서 작게 잘린 것처럼 보였다. Chromium도 화살표·높이가 검색칸과 달랐다. `appearance: none`으로 두 브라우저 모두 검색칸과 같은 모양이 됐다.

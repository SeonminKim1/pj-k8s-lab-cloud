# IMPLEMENT: ui-console-polish

## 진행 기록
- ▶ 1단계 (병렬) T1, T3, T4 시작: 계정 메뉴의 바탕인 공통 컴포넌트부터, 확인은 T1 → T3 → T4 순서로 하나씩 받는다.
- ✔ T1 완료: `Button` 크기 `icon`(36px), `ActionMenu`의 `trigger`·`buttonSize`·`header`·`describedBy`·`className`. 위치 상자를 `role="menu"` 바깥으로 옮겼다. 기존 위치 테스트는 바깥 상자 기준으로 고쳤고 새 테스트 4개를 더했다. `npm test` 1270개 통과.

## spec과 달라진 점
- 없음.

## 메모
- `Button` 주석의 "안에 `aria-hidden` 요소를 두지 않는다"는 사용량 화면에만 해당하는 규칙이다(024 SPEC "사용량 화면의 장식", 025 SPEC). 계정 버튼과 열기 버튼의 아이콘·`↗`를 쓰려면 이 범위를 밝혀야 해서 주석을 고쳤다.

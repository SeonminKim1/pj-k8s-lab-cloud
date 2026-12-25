# TASK: ui-console-frame-polish

## 실행 흐름
1. (묶음) T1, T2, T3 — 한 번에 구현하고 작업 확인도 한 번 받는다(유저 결정). 커밋은 작업별로 나눈다
2. (순차) T4

작업 셋(T1~T3)은 서로 다른 컴포넌트라 코드 의존이 없다. 위험한 작업(돈·권한·동시성 등)은 없어 작업 리뷰는 없다.

## 작업
- [ ] T1 [ui-console-frame-polish] 상단바: 제품 이름 링크와 두 줄 금액 영역 + 테스트(링크 이동, 좁은 화면 사이드바 닫힘, 값 없을 때 상자 없음) — 선행: 없음
- [ ] T2 [ui-console-frame-polish] 사이드바 요약 카드: 흰 카드, 개수 줄을 위로(라벨 + 숫자 + 막대), 사용량 보기 링크 삭제, 사이드바 배경 + 테스트(링크를 찾던 `AppSidebar.test.tsx`·`ConsoleLayoutPage.test.tsx` 고침) — 선행: 없음
- [ ] T3 [ui-console-frame-polish] 로그인·가입 소개 문장 교체 + 테스트 — 선행: 없음
- [ ] T4 [ui-console-frame-polish] `npm run preview`로 360·1280px 스크린샷 확인, `web-design-guidelines` 점검(스택 추가 완료 항목), 문서 갱신(025·029·033 spec, `docs/ui-design.md`, `docs/getting-started.md`, `docs/design-notes.md`, 로드맵), implement.md — 선행: T1, T2, T3

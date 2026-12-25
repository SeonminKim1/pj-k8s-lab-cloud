# IMPLEMENT: ui-console-frame-polish

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 상단바 | 완료 | 바깥 `p`(`flex: 1`) 안에 `Link to="/"`(`inline-flex`, 가로·세로 44px 이상). 금액은 값이 있을 때만 라벨·금액 두 줄과 왼쪽 세로선. 테스트: 링크 이름·주소, 사용량 화면에서 눌러 목록으로 감, 좁은 화면에서 같은 `/`로 가도 사이드바 닫힘 |
| T2 사이드바 카드 | 완료 | `CountLine`(한도를 알면 "Workspace 3 / 10"과 막대, 모르면 큰 숫자만)을 실행 줄 위로. "사용량 보기" 링크 삭제, 카드 흰 배경·그림자, 사이드바 배경 `--color-bg-soft`, 메뉴 마우스 올림 `--color-bg-muted`. 테스트: 순서(제목 → 개수 → 실행), 쿼터 없음이면 한도·막대 없음, 링크 없음, 메뉴 "사용량"으로 닫힘 |
| T3 소개 문장 | 완료 | 두 문장 + `<br>`. 테스트: 순서, 줄바꿈, "숫자+분" 없음 |
| T4 확인과 문서 | 완료 | lint·format·typecheck·`npm test`(1479)·build 통과. 개발 서버와 `vite preview`(빌드 결과)에서 API만 로컬 k3d로 넘겨 새 계정으로 확인: 제품 이름 링크 1280px 155×44·360px 44×44(리뷰 반영 뒤), 360px 목록·로그인 가로 넘침 0, 로그인·가입 360×640 첫 입력칸 아래 끝 275px. 콘솔 에러는 가입 직후 쿼터 400 `tenant_not_ready` 하나(029 `notReady`, 정상). 문서: 025·029·033 SPEC, `docs/ui-design.md`, `docs/getting-started.md`, `console/CLAUDE.md`, `docs/design-notes.md` 42, 로드맵 |

## spec과 달라진 점
- 없음.

## 변경: 2026-12-25 셀프 리뷰 반영
- 좁은 화면의 제품 이름 링크 폭이 22px라 WCAG 2.5.8(24px)보다 작았다. `min-width: 44px`로 고쳤다.
- 사이드바 테스트가 막대를 `QuotaBar`의 내부 속성(`data-size`)으로 찾던 것을 지우고 보이는 글자("Workspace 9 / 10", 한도 없으면 "/" 없음)로만 본다(스택 규칙).

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙 준수(컴포넌트 마크업·CSS만 바뀜)
- [x] 360px·1280px 화면 확인(개발 서버, 빌드 결과), 브라우저 콘솔 에러는 위의 정상 400뿐
- [x] `npm run typecheck`·`npm test`(1479)·`npm run build` 통과
- [x] `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(겹침 검사·연기 테스트)
- [x] web-design-guidelines 점검: 링크는 `Link`, 초점 링 `:focus-visible`, 링크 hover 밑줄, 로고 `aria-hidden`, 숫자 `tabular-nums`, 줄이는 링크에 `min-width: 0`. 고칠 것 없음(제품 이름의 `translate="no"`는 다른 화면도 쓰지 않아 이번에 더하지 않음)

## 메모
- T1 커밋만 따로 체크아웃해 테스트하는 확인은 임시 worktree 권한이 거부돼 하지 않았다. 마지막 커밋에서 전체 테스트가 통과한다.

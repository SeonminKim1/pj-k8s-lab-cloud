# IMPLEMENT: ui-console-copy-polish

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 실행 여유와 요금 카드 | 완료 | lib가 개수 항목을 `{ text, strong }`으로(1개 이상·제한 없음만 강조). 카드 제목 변경, 규칙은 `[앞, 강조, 뒤]` 조각으로 낱말 셋만 `strong`(`--color-info-text` 굵게). 테스트: 0개는 강조 없음, 강조 낱말, 목록 화면·E2E의 카드 이름 |
| T2 요금 안내 | 완료 | 회색 상자 안에 "요금 안내" 문단 + `ul` 세 줄. 테스트: 세 줄 문구 |
| T3 쿼터 영역 | 완료 | 제목 "지금 실행 중인 자원", 보조 문장 삭제, "월 사용량" 위 점선. 테스트: 제목, 머리에 제목만 있음 |
| T4 달 이동 줄 | 완료 | ‹ 달 제목 › ↻ 순서, `iconSm` + `aria-label`(`title`·`aria-hidden` 없음), `loading`이면 ↻ 회전(움직임 줄이기에서 멈춤). 테스트: 순서·이름·`title` 없음·`aria-hidden` 없음, 불러오는 중에만 `data-spinning="true"` |
| T5 확인과 문서 | 완료 | lint·format·typecheck·`npm test`(1483)·build 통과. 개발 서버(API만 로컬 k3d)와 `deploy/install.sh local` 빌드 결과에서 새 계정으로 확인: 1280·360px 스크린샷, 아이콘 버튼 30×30, 사용량 응답을 2.5초 늦춰 회전 중 `animation-name` 있음·응답 뒤 `none`, 360px 목록·대화상자·사용량 가로 넘침 0. 콘솔 에러는 가입 직후 쿼터 400 `tenant_not_ready` 하나(029 `notReady`, 정상). `npm run e2e` 2 passed. 문서: 039·022·029·032·023·024 SPEC, `docs/ui-design.md`, `docs/getting-started.md`, `console/CLAUDE.md`, `docs/design-notes.md` 43, 로드맵 |

## spec과 달라진 점
- 점선 색을 `--color-line`에서 `--color-line-strong`으로 바꿨다. 기본 선 색은 회색 배경에서 거의 보이지 않았다(T1~T4 확인 때 유저 결정). `spec.md`를 고쳤다.

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙 준수(강조 여부 판정은 lib, 컴포넌트는 그리기만)
- [x] 360px·1280px 화면 확인(개발 서버, 빌드 결과), 브라우저 콘솔 에러는 위의 정상 400뿐
- [x] `npm run typecheck`·`npm test`(1483)·`npm run build` 통과
- [x] `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(겹침 검사·연기 테스트)
- [x] web-design-guidelines 점검: 아이콘 버튼 `aria-label` 있음, 회전은 `transform`만·`prefers-reduced-motion`에서 멈춤, 목록은 `ul`. "장식 아이콘에 `aria-hidden`"은 024 "사용량 화면의 장식" 규칙이 우선이라 따르지 않았다(`aria-label`이 이름을 정해 그림은 읽히지 않는다, `docs/design-notes.md` 43.2)

## 메모
- 새 계정에는 실행 중인 것이 없어 화면에서는 모든 크기가 1개 이상이었다. "0개는 강조하지 않음"은 lib·카드 테스트로만 확인했다.
- 확인용 계정(`t044-…@example.com`)이 로컬 k3d 앱에 남아 있다.

## 변경: 2026-12-25 셀프 리뷰 반영
- `docs/ui-design.md` 쿼터 표시 표의 "머리 오른쪽"(지운 보조 문장) 행을 점선으로 나누는 규칙으로 바꿨다. 시안 `docs/ui-design.html`의 쿼터 머리도 새 제목으로 고치고 보조 문장을 지웠다.
- `QuotaOverview.module.css`의 `.head`에서 제목과 문장을 나란히 두던 flex·baseline 규칙을 지웠다(머리에 제목만 남음). `UsagePage` 주석의 조사("자원"은)를 고쳤다.

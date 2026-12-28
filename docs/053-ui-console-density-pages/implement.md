# IMPLEMENT: ui-console-density-pages

## 진행 기록
- ▶ 1단계 T1 시작 — 상세 view에 로고·짧은 사유를 더하고 사양을 숫자·단위로 나눈다.
- ✔ T1 완료 — `WorkspaceDetailView`에 `logo`(`logoOf`)·`failureShort`(실패일 때만 `failureShortLabel`)를 더하고, `spec`을 `WorkspaceSpecValues`(숫자·단위, `specValueOf` export)로 바꿨다. `WorkspaceSpecText`는 지웠다. 개요 화면은 컴파일되도록 "숫자 단위" 글자로만 임시로 잇는다(모양은 T4). lint·typecheck·format, 테스트 1549개 통과. 짧은 사유의 실패 조건을 빼면 테스트 2개가 실패함을 확인했다.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 화면 상태·사용자 동작을 브라우저에서 확인
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview`, 360px·데스크톱 레이아웃(가장 긴 값), 브라우저 콘솔, `web-design-guidelines` 점검
- [ ] 이번 변경으로 틀려진 문서를 고침
- [ ] task.md 체크리스트 모두 완료

## 메모
- 독립 리뷰(TASK 뒤, 작은 기능이라 한 번): 고칠 것 5건 반영(비중 합 완료 기준, 반올림 식, 문장 타이머 하나, 복사됨에서 다시 누름·실패, 빠진 파일 `workspaceToast`·`WorkspaceTable`). 정해 두면 좋은 것 중 꺼진 버튼은 "복사"로 보이기, `WorkspaceSpecValues` 타입을 반영했다. 같은 문장 다시 읽히기는 T2 테스트와 T7 확인에서 본다.
- 유저 요청으로 상세 화면 작업을 카드·개요·띠(T4)와 접속 카드(T5)로 나눴다.

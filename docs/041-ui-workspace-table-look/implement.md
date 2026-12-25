# IMPLEMENT: ui-workspace-table-look

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `CreatedAtView`·`WorkspaceLogo` 타입, `formatRelativeTime`·`formatLocalDate`·`createdAtViewOf`, `logoOf`. lib 테스트(경계값 59초·60초, 59분·60분, 23시간·24시간, 29일·30일, 미래 시각). lint·format·typecheck·`npm test`(1448) 통과 |
| T2 지금 시각 hook과 행 연결 | 완료 | `useMinuteClock`(60초마다, 언마운트 때 해제) hook 테스트 3. 표의 행에 `logo`·`createdAt`(`createdAtText` 대신). 목록 화면 테스트는 Date만 고정해 기대값을 "2시간 전"으로 바꾸고 1분 뒤 "방금" → "1분 전"을 더했다(`now`를 행 계산의 deps에서 빼면 실패함을 확인). 표는 아직 상대 시각 글자만 그린다(`<time>`은 T4). `npm test`(1452)·build 통과 |
| T3 상태 배지·상태 칸 | 완료 | `tokens.css` info 색, 배지 최소 폭 76px·가운데, 준비·시작·중지 중 파랑, 중지됨 노랑. 상태 칸을 배지 줄과 안내 줄로 나누고 "·"를 없앴다(글자로 이을 때는 공백 하나). 실패 사유는 위험 색. 컴포넌트·화면 테스트 기대값을 두 줄 배치로 바꿨다(색·클래스는 테스트하지 않는다). 개발 서버 + 가짜 API로 360px·1280px 화면을 찍어 가로 넘침 0, 콘솔 에러 없음. `npm test`(1452)·build 통과 |
| T4 로고·동작 버튼·만든 시각 | 완료 | 공식 로고 마크 파일(4,126바이트, 빌드에서 `/assets/`의 별도 파일)을 이름 앞 `<img alt="">`로(높이 18px·폭 14px, 원본 비율. 확인 때 16px가 작아 보여 유저 결정으로 키웠다). 주 버튼은 아이콘 SVG + "열기"·"시작", 최소 폭 76px. 만든 시각은 `<time dateTime title>`. "동작" 머리는 공통 표 CSS의 `.end`로 오른쪽 맞춤. 테스트: 버튼 글자·아이콘 숨김, `<time>` 제목·`dateTime`, 로고 위치(링크 바깥)·없는 종류. 목록·상세 360px·1280px 스크린샷 가로 넘침 0. `npm test`(1454)·build 통과 |

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙 준수(로고 여부·시각 계산은 lib, 지금 시각은 hook, 그리기는 components)
- [ ] 로컬 k3d에서 목록·상세 화면을 직접 확인(360px·1280px)
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview` 확인, 브라우저 콘솔 에러 없음, 바뀐 화면 파일을 web-design-guidelines로 점검
- [ ] `npm run e2e` 통과
- [ ] 틀려진 문서를 고침(고친 문서: )
- [ ] task.md 체크리스트 모두 완료

## 메모
- T1은 타입만 더하고 `WorkspaceTableRow`는 T2에서 바꾼다(행을 만드는 hook과 그리는 표가 같은 커밋에서 맞아야 typecheck가 통과한다).

# IMPLEMENT: ui-workspace-table-look

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `CreatedAtView`·`WorkspaceLogo` 타입, `formatRelativeTime`·`formatLocalDate`·`createdAtViewOf`, `logoOf`. lib 테스트(경계값 59초·60초, 59분·60분, 23시간·24시간, 29일·30일, 미래 시각). lint·format·typecheck·`npm test`(1448) 통과 |
| T2 지금 시각 hook과 행 연결 | 완료 | `useMinuteClock`(60초마다, 언마운트 때 해제) hook 테스트 3. 표의 행에 `logo`·`createdAt`(`createdAtText` 대신). 목록 화면 테스트는 Date만 고정해 기대값을 "2시간 전"으로 바꾸고 1분 뒤 "방금" → "1분 전"을 더했다(`now`를 행 계산의 deps에서 빼면 실패함을 확인). 표는 아직 상대 시각 글자만 그린다(`<time>`은 T4). `npm test`(1452)·build 통과 |
| T3 상태 배지·상태 칸 | 완료 | `tokens.css` info 색, 배지 최소 폭 76px·가운데, 준비·시작·중지 중 파랑, 중지됨 노랑. 상태 칸을 배지 줄과 안내 줄로 나누고 "·"를 없앴다(글자로 이을 때는 공백 하나). 실패 사유는 위험 색. 컴포넌트·화면 테스트 기대값을 두 줄 배치로 바꿨다(색·클래스는 테스트하지 않는다). 개발 서버 + 가짜 API로 360px·1280px 화면을 찍어 가로 넘침 0, 콘솔 에러 없음. `npm test`(1452)·build 통과 |
| T4 로고·동작 버튼·만든 시각 | 완료 | 공식 로고 마크 파일(4,126바이트, 빌드에서 `/assets/`의 별도 파일)을 이름 앞 `<img alt="">`로(높이 18px·폭 14px, 원본 비율. 확인 때 16px가 작아 보여 유저 결정으로 키웠다). 주 버튼은 아이콘 SVG + "열기"·"시작", 최소 폭 76px. 만든 시각은 `<time dateTime title>`. "동작" 머리는 공통 표 CSS의 `.end`로 오른쪽 맞춤. 테스트: 버튼 글자·아이콘 숨김, `<time>` 제목·`dateTime`, 로고 위치(링크 바깥)·없는 종류. 목록·상세 360px·1280px 스크린샷 가로 넘침 0. `npm test`(1454)·build 통과 |
| T5 확인과 문서 | 완료 | `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(겹침 검사, 가입부터 삭제까지). 로컬 k3d 배포(nginx)에서 360px·1280px 목록의 로고 5개가 모두 읽힘(`naturalWidth` 39), 가로 넘침 0, 콘솔 에러 없음. 문서: 024 색·배지 표, `docs/ui-design.md`, 026·037·038 SPEC, `console/CLAUDE.md`(`useMinuteClock`, `src/assets/`), `docs/design-notes.md` 40, 로드맵 |

## spec과 달라진 점
- 로고 크기: SPEC은 16px였으나 T4 확인 때 작아 보여 높이 18px·폭 14px로 키웠다(유저 결정). `spec.md`를 함께 고쳤다.

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙 준수(로고 여부·시각 계산은 lib, 지금 시각은 hook, 그리기는 components)
- [x] 목록·상세 화면을 직접 확인(360px·1280px, 개발 서버 + 가짜 API, 로컬 k3d 배포의 목록)
- [x] `npm run typecheck`·`npm test`(1454)·`npm run build` 통과
- [x] 빌드 결과 확인(로컬 k3d의 nginx 이미지), 브라우저 콘솔 에러 없음, web-design-guidelines 점검(`<img>` 폭·높이와 `alt=""`, 장식 아이콘 `aria-hidden`, 이름 `min-width: 0`, 시각 칸 `tabular-nums`. 고칠 것 없음)
- [x] `npm run e2e` 통과(2 passed)
- [x] 틀려진 문서를 고침(고친 문서: 024·026·037·038 SPEC, `docs/ui-design.md`, `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md`)
- [x] task.md 체크리스트 모두 완료

## 메모
- T1은 타입만 더하고 `WorkspaceTableRow`는 T2에서 바꾼다(행을 만드는 hook과 그리는 표가 같은 커밋에서 맞아야 typecheck가 통과한다).
- 코드 리뷰(2026-12-25) 지적 둘을 받아들이고 코드는 고치지 않았다.
  - 상대 시각은 브라우저 시계 기준이라 PC 시계가 틀리면 그만큼 틀린다. SPEC "만든 시각 칸"에 받아들인다고 적었다.
  - `now`가 행 계산의 의존성이라 1분마다 모든 행을 다시 만들고 그린다(정렬 포함). 행은 10개 이하이고 폴링(5초·30초)도 이미 새 목록으로 같은 일을 하므로 받아들인다. 그 행의 초점 effect는 ⓘ가 초점을 가진 채 사라졌을 때만 움직인다.

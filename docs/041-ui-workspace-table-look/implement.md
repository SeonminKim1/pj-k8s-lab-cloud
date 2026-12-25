# IMPLEMENT: ui-workspace-table-look

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `CreatedAtView`·`WorkspaceLogo` 타입, `formatRelativeTime`·`formatLocalDate`·`createdAtViewOf`, `logoOf`. lib 테스트(경계값 59초·60초, 59분·60분, 23시간·24시간, 29일·30일, 미래 시각). lint·format·typecheck·`npm test`(1448) 통과 |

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

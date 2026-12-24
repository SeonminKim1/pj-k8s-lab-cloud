# IMPLEMENT: ui-workspace-status-hint

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 짧은 사유·행 안내 판정 | 완료 | lint·format·typecheck·`npm test`(1298)·build 통과 |
| T2 `InfoTip` | 완료 | 테스트 19개. 번짐 막기·풍선 제외·다음 틱 채우기·문장 바뀜 재측정·오른쪽 맞춤·언마운트 판정을 하나씩 빼면 각각 실패. 전체 `npm test`(1317)·build 통과 |
| T3 표 연결 | 완료 | `npm test`(1321)·lint·typecheck·build 통과. 행의 초점 옮기기를 빼면 목록 화면 테스트 실패. Chromium·WebKit·Firefox × 1280·360px: 풍선이 화면 안(360px은 오른쪽 8px 맞춤), Esc로 닫힘, ⓘ에 초점을 둔 채 폴링으로 회복하면 이름 링크로 초점, 페이지 가로 넘침 없음, 콘솔 에러 없음(Firefox의 Pretendard 글꼴 파일 경고만, 기존) |
| T4 E2E와 문서 | 완료 | `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(목록 풍선 단계 추가). 로컬 배포 빌드에서 세 브라우저 × 360·1280px 풍선·Esc·초점·넘침·콘솔 확인. web-design-guidelines 점검: 지적 없음 |

## spec과 달라진 점
- 없음

## 메모
- `InfoTip`의 Tab 닫기는 버튼의 keydown에서만 받는다. blur로 받으면 풍선 글자를 누를 때(초점이 body로 감) 닫혀 버린다.
- `FAILURE_MESSAGES`를 export했다. 짧은 사유 표와 코드 목록이 같은지 테스트가 비교하려고.

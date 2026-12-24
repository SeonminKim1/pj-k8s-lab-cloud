# IMPLEMENT: ui-workspace-status-hint

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 짧은 사유·행 안내 판정 | 완료 | lint·format·typecheck·`npm test`(1298)·build 통과 |
| T2 `InfoTip` | 완료 | 테스트 19개. 번짐 막기·풍선 제외·다음 틱 채우기·문장 바뀜 재측정·오른쪽 맞춤·언마운트 판정을 하나씩 빼면 각각 실패. 전체 `npm test`(1317)·build 통과 |

## spec과 달라진 점
- 없음

## 메모
- `InfoTip`의 Tab 닫기는 버튼의 keydown에서만 받는다. blur로 받으면 풍선 글자를 누를 때(초점이 body로 감) 닫혀 버린다.
- `FAILURE_MESSAGES`를 export했다. 짧은 사유 표와 코드 목록이 같은지 테스트가 비교하려고.

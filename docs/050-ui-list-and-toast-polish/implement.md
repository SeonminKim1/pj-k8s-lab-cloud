# IMPLEMENT: ui-list-and-toast-polish

## 진행 기록
- ✔ T1 완료(051): 실행 한도 기본값 CPU 4·메모리 8Gi. `docs/051-component-tenant-quota-double/implement.md`.
- ✔ T2 완료: `ToastInput`·`WorkspaceToastContent`의 `title`·`detail`, `lib/toastText.ts` `toastSpeech`, `ToastIcon`, `ToastRegion` grid 배치(× 닫기 DOM 마지막).
- ✔ T3 완료: 이름 `<col>` 128px, 표 최소 폭 824px 하나, 안내 띠 `<ul>` 세 줄 + `<strong>`.
- ✔ T4 완료: 브라우저 확인, e2e, 웹 디자인 가이드 점검, 문서.

## 직접 확인 (로컬 dev 서버 + k3d `k8s-lab-app` API, Playwright Chromium, 체험 계정)
목록 응답은 가짜(긴 이름·실패 행 포함)로 바꾸고, 시작은 202, 중지는 연결 끊김으로 흉내 냈다.

| 폭 | 토스트 | 이름 열 실측 | 페이지 가로 넘침 |
|---|---|---|---|
| 1280px | 성공(제목·설명) + 실패(다시 시도) 두 개 쌓임. 30자 이름 제목이 낱말 단위로 두 줄 | 155px(049는 약 300px). 다른 열: 184·155·165·136·204px | 없음 |
| 1024px·768px | | 128px(표 최소 폭 824px, 768px은 표 영역만 스크롤) | 없음 |
| 360px | 폭을 채워 같은 모양, 낱말 중간 끊김 없음 | 128px(화면 절반 이하) | 없음 |

- 안내 띠: 1280px은 세 줄 + 오른쪽 위 "요금 보기", 360px은 세 줄 아래 "요금 보기". 049의 줄 앞 "·" 매달림이 없어졌다.
- `npm run e2e`(로컬 dev 서버 대상) 2개 통과.
- 웹 디자인 가이드 점검: × 버튼 `aria-label`, 장식 아이콘 `aria-hidden`, `role="status"`, 움직임 줄이기, 긴 글자(`overflow-wrap: anywhere`, `min-width: 0`) 모두 맞다. 고친 것 없음.

## spec과 달라진 점
- × 버튼은 시안의 32px 칸이 아니라 모달 닫기와 같은 30px(`iconSm`)이다(PLAN에서 정함).

## 코드 리뷰 반영
- 반영: 다시 시도 건너뜀 토스트를 `info`에서 `error`로(성공과 같은 "i"로 5초 뒤 사라지면 요청이 간 것으로 읽힌다). 026·050 SPEC도 고쳤다.
- 반영: `tests/k8s/test_workspace_api.py`에 `TENANT_QUOTA_CPU=500m`(새 기본 한도로 개수 한도 테스트가 small 8개를 실제로 띄워 로컬 노드를 채우지 않게). 그 파일 5개 통과.
- 반영하지 않음: "기본 한도가 노트북 몫(약 3코어·5GiB)보다 커서 계정 하나가 노드를 다 쓸 수 있다". 051 PRD에서 유저가 이 대가를 알고 정했다(`docs/design-notes.md` 51.1). 낮출 때는 prod overlay에 `TENANT_QUOTA_CPU`·`TENANT_QUOTA_MEMORY`를 넣는다.

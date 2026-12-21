# PRD: api-workspace-sizes

## 배경과 목적
콘솔에서 workspace를 만들 때(`ui-workspace-create`) 유저는 크기(`small`·`medium`·`large`)를 고른다. 크기마다 사양(CPU·메모리·디스크)과 시간당 단가가 다르지만, 이 값은 백엔드 상수(`SIZE_PRESETS`, `UNIT_PRICES`)에만 있고 알려 주는 API가 없다. 이 기능은 크기 프리셋 목록을 돌려주는 API를 연다. 콘솔이 값을 따로 적으면 백엔드 값이 바뀔 때 화면이 틀리므로, 값은 백엔드 한 곳에만 둔다.

## 대상
- 유저: 만들기 전에 크기별 사양과 가격을 보고 고른다.
- 이후 기능: `ui-workspace-create`가 이 목록으로 크기 선택지를 그린다.

## 하는 일
로그인한 유저가 부르면 크기 프리셋 전체를 돌려준다(추정: 로그인 필요. 콘솔은 로그인 뒤에만 만들기 화면을 보인다).

| 항목마다 | 설명 |
|---|---|
| 크기 이름 | 생성 API의 `size`에 그대로 넣는 값 |
| 사양 | CPU, 메모리, 디스크(PVC) 용량 |
| 단가 | 지금 만들면 적용되는 시간당 단가(정수 원/시간) |

- 순서는 작은 것부터다(추정).
- 사양을 쿠버네티스 표기(`500m`, `1Gi`) 그대로 줄지, 화면에 쓰기 쉬운 숫자로 줄지는 SPEC에서 정한다.
- 생성 API의 기본 크기(`small`)를 알려 줄지는 SPEC에서 정한다.

## 규칙
`CLAUDE.md` "API 경로", "에러 상태 코드", "과금"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **값은 기존 상수를 그대로 읽는다**: `SIZE_PRESETS`(operator가 매니페스트에 쓰는 값)와 `UNIT_PRICES`(구간을 열 때 스냅샷하는 값)를 응답으로 바꾸기만 한다. 응답 값과 실제 적용 값이 어긋나지 않게 값을 다시 적지 않는다.
- **단가는 "지금" 값이다**: 단가는 구간이 열릴 때 스냅샷하므로(`CLAUDE.md` "과금"), 응답 이후 단가가 바뀌면 그 뒤에 여는 구간부터 새 단가다. 응답 문서(OpenAPI)에 이 점을 적는다.
- **스토리지는 과금하지 않는다**: 디스크 용량은 사양으로만 보이고 단가에 들지 않는다(`CLAUDE.md` "과금").
- **경로는 workspace 경로 밖에 둔다**: `/api/v1/workspaces/{name}`의 이름 자리와 겹치지 않게 한다(예: `sizes`도 올바른 workspace 이름이다). 정확한 경로는 SPEC에서 정한다.

## 완료 기준
- 로그인한 유저가 API로 세 크기의 사양과 단가를 받고, 값이 `SIZE_PRESETS`·`UNIT_PRICES`와 같다(테스트로 확인).
- 상수의 값을 바꾸면 코드 수정 없이 응답에 반영된다(가짜 상수를 넣은 테스트로 확인).
- 크기를 더하면 `WorkspaceSize`·`SIZE_PRESETS`·`UNIT_PRICES` 셋에 함께 넣어야 하고, 하나라도 빠지면 테스트가 실패한다(기존 키 일치 테스트). 응답은 `WorkspaceSize`를 돌므로 따라온다.

## 범위 제외
| 다루지 않는 것 | 다루는 곳 |
|---|---|
| 크기 선택 화면 | `ui-workspace-create` |
| 타입별로 다른 크기 목록 | 하지 않음. 지금 타입은 `notebook` 하나이고 크기는 타입과 무관하다 |
| 로그인 전 공개 가격표 | 하지 않음(추정) |
| 단가 변경 이력, 예약된 단가 변경 | 하지 않음 |
| GPU 프리셋 | `domain-workspace-gpu-preset`(Tier 2). 프리셋이 늘면 이 응답에 그대로 나온다 |

## 관련 문서
- `backend/src/models/workspace_models.py` `SIZE_PRESETS`, `backend/src/models/usage_segment_models.py` `UNIT_PRICES`
- `docs/010-api-workspace/spec.md` 생성 API의 `size`
- `docs/015-domain-usage-segment/spec.md` 단가 스냅샷
- `docs/roadmap.md` `ui-workspace-create` 행

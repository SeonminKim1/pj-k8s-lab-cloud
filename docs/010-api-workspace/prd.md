# PRD: api-workspace

## 배경과 목적
workspace의 원하는 상태는 이제 `Workspace` CR에 둔다(`docs/design-notes.md` 1.2). 그런데 HTTP API는 아직 MongoDB의 job을 만들고 읽는다. 그래서 API로 만든 것을 operator가 볼 수 없고, 개수 제한도 Quota가 아니라 앱 코드의 슬롯으로 지킨다.

이 기능은 job API(생성·목록·상세·삭제)를 `Workspace` CR 조작으로 옮기고, 경로를 `/api/v1/workspaces`로 바꾼다. 그리고 job과 MongoDB를 코드에서 없앤다.

## 대상
- 유저: 콘솔(이후 `ui-workspace-*`)이나 API로 자기 workspace를 만들고, 목록과 상세를 보고, 지운다.
- 이후 기능: `api-workspace-lifecycle`(중지·시작), `domain-workspace-notebook`(상세에 URL·토큰)이 이 API를 넓힌다.

## 하는 일

### 1. 네 API를 CR 조작으로
| 동작 | 하는 일 |
|---|---|
| 생성 | 이름·타입·크기를 받아 유저 네임스페이스에 `Workspace` CR을 만들고 바로 응답한다. 클러스터 반영은 operator가 한다 |
| 목록 | 자기 workspace 전체를 최신순으로, `status` 필터를 지원한다(페이지 없음) |
| 상세 | 자기 workspace 하나 |
| 삭제 | CR을 지우고 바로 응답한다. 하위 리소스 정리는 쿠버네티스(Foreground 전파)와 operator가 한다 |

- workspace는 이름으로 가리킨다(`CLAUDE.md` "API 경로"). job의 서버 생성 ID는 없어진다.
- 상태는 CR의 `status.phase`를 소문자로 보여 준다. operator가 아직 쓰지 않았으면 `pending`이다.

### 2. 생성 전 `Tenant` 확인
- `Tenant`가 `Ready`일 때만 만든다(`CLAUDE.md` "멀티테넌시·제한").
- `Tenant`가 없으면 멱등으로 다시 만들고 400(준비 중)으로 응답한다. 가입 때 `Tenant` 생성이 실패했을 수 있기 때문이다(`api-auth`).
- `Ready`가 낡았을 수 있다. `Ready`인데 생성이 네임스페이스 없음·지워지는 중·Quota 미준비로 거절되면 역시 400(준비 중)이다(`component-operator-tenant` 넘김 규칙).

### 3. 정리 중인 workspace
삭제 요청 뒤 하위 리소스가 정리되는 동안 CR은 남아 있다.

| 어디서 | 보이는 것 |
|---|---|
| 목록 | 상태 `deleting`으로 보인다. 개수 한도에 들어가므로, 화면의 개수와 한도가 맞게 한다 |
| 상세·삭제 | 없는 것과 같은 404 |
| 같은 이름으로 생성 | 400(정리 중). 이름 중복과 다른 코드다 |

- `deleting`은 API에만 있는 상태다. CR의 `status.phase` 값 목록(CRD enum)에는 넣지 않는다. 응답 상태 값 목록을 어떻게 나눌지는 SPEC에서 정한다.
- 목록의 `status` 필터도 `deleting`을 받는다(응답에 나오는 상태 값은 모두 필터할 수 있다).
- 콘솔은 `deleting` 항목을 열지 않는다(상세가 404). `ui-workspace-list`에 넘긴다.

### 4. job과 MongoDB 제거
- job 라우터·서비스·저장소·모델·스키마·에러 코드와 테스트를 없앤다. 기존 `api-job-*` 테스트 시나리오는 workspace 테스트로 옮긴다.
- MongoDB 클라이언트, 설정, 의존 패키지를 없앤다. 문서의 MongoDB 언급도 고친다: `backend/CLAUDE.md`(고유 모듈, 통합 테스트 예외), `README.md`(실행 방법·환경 변수), `docs/overview.md`.
- 슬롯 기반 개수 제한은 없어진다. 개수 제한은 Quota가 맡는다.

## 규칙
`CLAUDE.md` "멀티테넌시·제한", "API 경로", "에러 상태 코드", "핵심 도메인 — workspace", "operator 패턴"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **정리 중인 workspace는 목록에 `deleting`으로 보인다**(위 3). `CLAUDE.md` "멀티테넌시·제한"에 반영했다.
- **응답에 id가 없다**: 이름이 유저 안에서 유일한 식별자이므로 CR `uid`를 따로 내보내지 않는다. 과금 화면이 지워진 workspace를 가리켜야 하면 그 기능에서 더한다.
- **job API는 바로 없앤다**: 아직 콘솔이 쓰지 않으므로 옛 경로를 남기지 않는다.

## 완료 기준
- 유저가 workspace를 만들면 CR이 생기고, 목록·상세에 `pending`으로 보이고, 지우면 CR이 사라진다.
- 다음이 400이고 각각 다른 코드다: 한도 초과(11번째), 이름 중복, 같은 이름이 정리 중, `Tenant` 준비 중.
- 남의 것·없음·정리 중·잘못된 이름은 상세·삭제에서 같은 404다.
- 정리 중인 workspace는 목록에 `deleting`으로 보인다.
- Quota 개수 제한, 정리 중 이름, `Tenant` 준비 여부는 k3d + tenant operator에 붙는 클러스터 테스트로 확인한다(가짜 객체로는 확인할 수 없다).
- 코드와 문서에 job과 MongoDB가 남지 않고, `api-job-*`에서 옮긴 시나리오를 포함해 테스트가 통과한다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| 하위 리소스(PVC·Deployment·Service) 만들기, `status.phase` 쓰기, finalizer | `component-operator-workspace` |
| 중지·시작(`desiredState` 변경) | `api-workspace-lifecycle` |
| 접속 URL·노트북 토큰을 상세에 보여 주기 | `domain-workspace-notebook`, 이후 `api-workspace` 수정 |
| 목록 페이지네이션 | 필요해질 때(한도 10개) |
| 옛 MongoDB `jobs` 데이터 이전 | 하지 않음(실제 유저가 없다) |

## 관련 문서
- `CLAUDE.md` "멀티테넌시·제한", "에러 상태 코드", "핵심 도메인 — workspace"
- `docs/003-api-auth/spec.md` "다른 기능에 넘기는 규칙"(생성 전 `Tenant` 보정. `api-job-*` 대상 규칙도 이어받는다)
- `docs/008-domain-workspace-crd/spec.md` "다른 기능에 넘기는 규칙"(정리 중 판별, 삭제 직후 Quota 지연, 초 단위 생성 시각). 삭제 직후 Quota 지연은 SPEC에서 허용 여부와 테스트 순서를 정한다
- `docs/009-component-operator-tenant/spec.md` "다른 기능에 넘기는 규칙"(낡은 `Ready`)
- `docs/004`~`007-api-job-*/spec.md`(옮길 테스트 시나리오와 응답 모양)

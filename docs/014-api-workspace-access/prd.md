# PRD: api-workspace-access

## 배경과 목적
operator는 notebook workspace마다 접속 URL(`status.url`)과 노트북 토큰(Secret)을 만든다(`domain-workspace-notebook`). 그런데 API 응답에는 둘 다 없다. 그래서 유저는 workspace를 만들어도 브라우저로 열 수 없다.

이 기능은 workspace 응답에 접속 URL을 싣는다. 상세 응답에는 소유자에게만 노트북 토큰도 싣는다. 이 기능이 끝나면 유저가 처음으로 API만으로 노트북을 열 수 있다.

## 대상
- 유저: 자기 workspace의 URL과 토큰으로 JupyterLab을 연다.
- 이후 기능: `ui-workspace-list`·`ui-workspace-create`의 "열기" 버튼. 목록의 URL로 링크를 보이고, 누르면 상세를 불러 토큰을 받는다.

## 하는 일
| 응답 | 접속 URL | 노트북 토큰 |
|---|---|---|
| 상세 | 싣는다 | 싣는다(소유자만) |
| 목록, 생성, 중지·시작 | 싣는다 | 싣지 않는다 |

- URL은 CR의 `status.url`을 그대로 쓴다. 토큰은 workspace 이름과 같은 Secret에서 읽는다.
- 값이 아직 없으면 null이다. 예를 들어 operator가 아직 반영하지 않았거나 Secret이 아직 없을 때다.
- workspace 상태(`pending`·`running`·`stopped`·`failed`)와 상관없이, 값이 있으면 싣는다. 열기 버튼을 켤지는 콘솔이 `status`로 정한다.

## 규칙
`CLAUDE.md` "유저·인증"(노트북 접속 토큰, URL 호스트), "권한 분리", "에러 상태 코드"를 따른다. `docs/013-domain-workspace-notebook/spec.md` "다른 기능에 넘기는 규칙"도 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **토큰은 상세에만 싣는다**: 목록·생성·중지·시작 응답에는 싣지 않는다. 토큰이 오가는 곳을 한 곳으로 줄인다. 목록이 workspace마다 Secret을 읽지 않게 하는 효과도 있다.
- **이 CR 소유의 Secret만 믿는다**: Secret이 없거나, ownerReferences에 이 CR의 uid가 없거나, 형식이 틀리면 토큰을 null로 둔다. 같은 이름을 지웠다 다시 만드는 경합 중에 옛 workspace의 토큰을 보이지 않기 위해서다.
- **토큰 원문은 응답에만 싣는다**: 로그·에러 메시지에 남기지 않는다.
- 소유자 확인과 404 규칙은 기존 상세와 같다. 남의 것·없음·정리 중·잘못된 이름은 모두 같은 404다.

## 완료 기준
- 유저가 notebook workspace를 만들고 `running`이 되면, 상세 응답의 URL과 토큰으로 `{url}lab?token={토큰}`을 열어 JupyterLab에 들어갈 수 있다.
- 목록 응답에는 URL이 보이고 토큰은 보이지 않는다.
- 다른 유저는 그 workspace의 상세를 404로만 받는다.
- 위 흐름은 k3d + operator에 붙는 클러스터 테스트로 확인한다. 이때 API 서비스 계정 권한(유저 네임스페이스 Secret `get`만)으로 토큰을 읽을 수 있는지도 본다.

## 범위 제외
| 다루지 않는 것 | 다루는 기능 |
|---|---|
| URL·토큰 생성, Secret·Ingress 반영 | `domain-workspace-notebook`(완료) |
| 토큰 재발급(바꾸기) | 하지 않음. 필요해지면 별도 기능 |
| 열기 버튼, 토큰을 붙인 링크 만들기 | `ui-workspace-*` |
| TLS(HTTPS), 공용 도메인 쿠키 문제 | 배포 |

## 관련 문서
- `docs/013-domain-workspace-notebook/spec.md` "다른 기능에 넘기는 규칙", "권한"
- `docs/010-api-workspace/spec.md` 상세·목록 응답과 404 규칙
- `K8sService.get_secret_token`(없음·남의 것·형식 틀림이면 None)

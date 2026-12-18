# PRD: domain-workspace-notebook

## 배경과 목적
workspace를 만들면 JupyterLab Pod가 뜨고 `running`이 되어 과금 대상이 된다(이후 `component-metering`). 그런데 유저가 노트북에 들어갈 길이 없다.
- 클러스터 밖에서 닿는 주소(Ingress)가 없다.
- 노트북 토큰을 서버가 정하지 않아, Jupyter가 컨테이너 로그에만 남기는 임의 토큰을 쓴다.

이 기능은 notebook workspace마다 접속 URL과 노트북 토큰을 만든다. URL은 CR의 `status.url`에, 토큰은 operator가 만든 Secret에만 둔다. 이것을 API 응답으로 소유자에게 보여 주는 일은 이어지는 `api-workspace-access`이 한다.

## 대상
- 유저: 브라우저로 자기 노트북 URL에 토큰을 넣어 JupyterLab에 들어간다.
- 이후 기능: `api-workspace-access`(상세에 URL·토큰), `ui-workspace-*`(열기 버튼), 배포(TLS).

## 하는 일

### 1. 접속 URL
- workspace마다 Traefik Ingress를 만든다. 호스트는 workspace마다 다른 불투명 ID이고(사용자 결정, 이름·유저 ID를 넣지 않는다), 뒤에 붙는 도메인은 sslip.io 같은 와일드카드 DNS다. 서버 IP가 이름에 들어 있어 DNS를 따로 관리하지 않는다.
- 도메인과 scheme·포트는 operator 설정으로 정한다. 로컬 k3d와 배포 VM은 주소가 다르기 때문이다.
- operator가 URL을 `status.url`에 쓴다. 호스트에 유저가 지은 이름이 없어, 인증서 공개 기록·DNS 조회에 개인정보가 남지 않는다.

### 2. 노트북 토큰
- operator가 workspace마다 한 번 암호학적 난수로 토큰을 만들어 Secret에 둔다. 노트북 컨테이너는 이 Secret에서 토큰을 받는다.
- **토큰은 workspace를 지울 때까지 그대로다.** 중지·시작해도 바뀌지 않아, 열어 둔 탭과 북마크가 재시작 뒤에도 동작한다(사용자 결정).
- 토큰은 CR·목록·로그에 남기지 않고, 컨테이너에는 Secret 참조로만 넘긴다(`CLAUDE.md` "유저·인증"). Deployment·Pod spec에 원문을 넣으면 `kubectl get -o yaml`·`describe`로 보인다. API는 기존 RoleBinding의 Secret `get`으로만 읽는다.

### 3. 삭제
- Ingress와 Secret도 다른 하위 리소스처럼 ownerReferences로 workspace에 묶이고, 삭제 때 operator가 지운 뒤 CR이 사라진다(`CLAUDE.md` "삭제").
- `component-operator-workspace`가 넘긴 대로 Ingress·Secret을 렌더러에 더해 기존 apply·삭제 흐름이 다루게 한다. 다른 점은 토큰 하나다(아래 "규칙").

## 규칙
`CLAUDE.md` "유저·인증"(노트북 토큰), "멀티테넌시·제한"(NetworkPolicy는 Traefik에서 오는 트래픽을 이미 허용), "핵심 도메인 — workspace"(템플릿 방식, 서버 고정값), "operator 패턴"을 따른다. 이 기능에서 새로 정하는 것은 다음과 같다.
- **이번에는 HTTP만 한다(사용자 결정).** 실제 유저에게 열기 전에 TLS가 필요하다는 규칙과, 노트북 호스트는 비밀이 아니고 접근 제어는 토큰이 한다는 규칙은 `CLAUDE.md` "유저·인증"에 옮겼다. TLS는 8단계 배포에서 붙이고 `docs/roadmap.md`에 조건으로 남긴다. URL의 scheme은 설정이라 TLS를 붙여도 이 기능의 코드는 바뀌지 않게 한다.
- **토큰 난수는 렌더러가 아니라 operator가 만든다.** 렌더러는 입력만으로 결과가 정해지는 순수 함수이고, 매 반영마다 새로 만들면 토큰이 바뀐다. operator가 Secret에 있는 토큰을 읽어 렌더러에 넘기고, 없을 때만 새로 만든다(SPEC).

## 완료 기준
- workspace가 `running`이 되면 `status.url`이 있고, 그 URL에 토큰을 붙여 열면 Traefik을 거쳐 JupyterLab이 응답한다.
- 토큰 없이 열거나 틀린 토큰이면 노트북을 쓸 수 없다. 확인은 토큰이 필요한 엔드포인트(예: `/api/contents`)로 한다(`/api`는 토큰 없이 응답한다).
- 중지 뒤 다시 시작해도 같은 토큰으로 들어간다.
- 토큰 원문이 CR, Deployment·Pod spec, operator 로그, 노트북 컨테이너 로그(Jupyter 시작 로그의 접속 URL 포함)에 없다.
- 지우면 Ingress·Secret도 남지 않는다.
- 위 흐름은 k3d + operator에 붙는 클러스터 테스트로 확인한다.

## 범위 제외
| 다루지 않는 것 | 다루는 곳 |
|---|---|
| 상세 API에 URL·토큰 보여 주기 | 이어지는 `api-workspace-access` |
| TLS(HTTPS), 배포 VM의 도메인 값 | 8단계 배포 |
| 토큰 다시 만들기(유출 시 교체) | 필요해지면 별도 기능. 지금은 workspace를 지우고 다시 만든다 |
| 콘솔의 열기 버튼 | `ui-workspace-*` |
| 유휴 판정(JupyterLab `/api/status`) | `component-idle-stop` |

## 관련 문서
- `docs/011-component-operator-workspace/spec.md` "다른 기능에 넘기는 규칙"(Ingress·Secret을 kind 표와 operator 권한에 더함)
- `docs/010-api-workspace/spec.md` "다른 기능에 넘기는 규칙"(URL·토큰은 상세에만)
- `docs/008-domain-workspace-crd/spec.md`(`status.url`은 이 기능에서)
- `docs/design-notes.md` 6.5(API의 Secret 읽기 권한)

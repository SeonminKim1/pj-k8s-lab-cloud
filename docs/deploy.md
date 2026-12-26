# 배포 (엘리스 클라우드 VM + k3s)

플랫폼 전체를 VM 한 대의 k3s에 올리는 절차다. 로컬 개발·테스트는 `docs/getting-started.md`에 있다.

## 구성
![배포 구조](architecture/06-deployment.svg)

| 구성요소 | 위치 | 비고 |
|---|---|---|
| CRD·권한 | `deploy/crds/`, `deploy/rbac/` | 로컬 k3d와 같은 파일 |
| PostgreSQL 17 | `k8slab-system` StatefulSet 1개, local-path PVC 10Gi | API·operator·백업 Pod만 접속(NetworkPolicy) |
| API | `k8slab-system` Deployment 1개 | 시작 전 initContainer가 `alembic upgrade head` |
| operator | `k8slab-system` Deployment 1개, `Recreate` | 둘이 겹쳐 돌지 않게 한다(`docs/design-notes.md` 11.3) |
| 콘솔 | `k8slab-system` Deployment 1개(nginx) | 콘솔 호스트의 `/api`는 API로, 나머지는 콘솔로 |
| TLS | cert-manager + Let's Encrypt DNS-01(Cloudflare) | 콘솔 호스트와 `*.{노트북 도메인}`을 한 인증서로 받아 Traefik 기본 인증서로 쓴다 |
| 백업 | CronJob, 매일 UTC 18시 `pg_dump` | 같은 노드의 PVC에 7일 보관 |

- 매니페스트는 kustomize다. 공통은 `deploy/app/base/`, 환경별 값은 `deploy/app/overlays/{local,prod}/`에 둔다.
- 이미지는 두 개다. `k8slab-backend`(API·operator·마이그레이션 공용, `backend/Dockerfile`), `k8slab-console`(`console/Dockerfile`).
- 이미지 레지스트리는 쓰지 않는다. 맥에서 빌드해 SSH로 VM의 k3s에 바로 넣는다(VM이 한 대라 레지스트리 로그인·공개 설정·요금을 없앤다).
- 비밀 값(DB 비밀번호, JWT 키, Cloudflare 토큰)은 저장소에 두지 않는다. `deploy/install.sh`가 처음 한 번 만들고, 다시 실행해도 바꾸지 않는다.

## 비밀 값과 키가 있는 곳
저장소에는 어느 것도 두지 않는다.

| 값 | 위치 | 누가 만드나 |
|---|---|---|
| HTTPS 인증서·개인 키 | VM 클러스터 Secret `kube-system/k8slab-tls` | cert-manager가 만들고 만료 30일 전에 갱신한다. 개인 키는 VM 밖으로 나가지 않는다 |
| Let's Encrypt 계정 키 | VM 클러스터 Secret `cert-manager/letsencrypt-account` | cert-manager |
| Cloudflare API 토큰 | VM 클러스터 Secret `cert-manager/cloudflare-api-token` | 첫 `release` 때 환경 변수로 넘기면 `deploy/install.sh`가 넣는다 |
| DB 비밀번호, JWT 키 | VM 클러스터 Secret `k8slab-system/k8slab-db`·`k8slab-api` | `deploy/install.sh`가 처음 한 번 랜덤으로 |
| VM SSH 개인 키 | 맥 `~/.ssh/k8slab`(별칭·IP는 `~/.ssh/config`) | `deploy/prod.sh init` |
| 클러스터 관리자 인증서(kubeconfig) | 맥 `~/.kube/k8slab-prod.yaml`(권한 600) | `deploy/prod.sh setup` |

- Secret은 VM 디스크의 k3s 데이터(`/var/lib/rancher/k3s/server/`)에 저장된다. VM을 새로 만들면 인증서는 다시 받고, DB 비밀번호·JWT 키는 새로 만들어진다(DB도 새로 시작한다).
- 맥의 두 파일은 VM과 클러스터 전체에 닿는 열쇠다. 잃어버리면 `deploy/prod.sh init`·`setup`으로 다시 만들고, 새어 나갔다면 VM의 `~/.ssh/authorized_keys`에서 키를 지우고 k3s 인증서를 바꾼다.

## 자원 예산 (C-4: 4코어, 8GB)
| 몫 | 설정(requests / limits) | 실측(로컬, 유휴) |
|---|---|---|
| 플랫폼(PostgreSQL, API, operator, 콘솔) | CPU 0.31코어 / 메모리 1.6GiB | 약 270MiB |
| Traefik·cert-manager·CoreDNS 등 | 차트 기본값 | 약 130MiB |
| 노드 전체(k3s 포함, workspace 1개) | | 약 1.6GiB |
| 노트북 | 나머지(약 3코어, 5GiB 이상) | |

- 실측은 `kubectl top`(로컬 k3d, 2026-12-22)이다. VM에서 다시 잰다.
- 유저당 실행 한도 기본값(CPU 4, 메모리 8Gi)은 노트북 몫보다 크다(051). 한 유저가 노드를 다 쓸 수 있고, 그동안 다른 유저의 새 workspace는 `Failed`(`unschedulable`)로 보이다가 자리가 나면 뜬다. requests와 limits가 같아 노드는 넘치지 않는다. 공개 기간에 더 켤 수 있게 하려고 받아들였다. 유저가 늘면 `TENANT_QUOTA_CPU`·`TENANT_QUOTA_MEMORY`로 낮춘다.

## 값 정하기
배포 전에 아래를 정하고 `deploy/app/overlays/prod/`에 적는다. `deploy/install.sh prod`는 `CHANGE_ME`나 `example.com`이 남아 있으면 멈춘다.

| 값 | 예 | 적는 곳 |
|---|---|---|
| 콘솔 호스트 | `k8slab.example.com` | `kustomization.yaml`의 Ingress 호스트, `tls.yaml`의 `dnsNames[0]` |
| 노트북 도메인 | `ws.example.com` | `operator.env`의 `WORKSPACE_HOST_DOMAIN`, `tls.yaml`의 `dnsNames[1]`(`*.ws.example.com`) |
| 인증서 알림 이메일 | | `tls.yaml`의 `email` |
| 이미지 태그 | `v1.0.0`(빼면 커밋 해시) | `kustomization.yaml`의 `newTag` 두 곳(`deploy/prod.sh release`가 바꾼다) |

- 노트북 URL 설정 세 값은 `WORKSPACE_HOST_DOMAIN`, `WORKSPACE_URL_SCHEME=https`, `WORKSPACE_URL_PORT=`(빈 값, 기본 포트)다.
- 도메인은 Cloudflare DNS로 관리해야 한다(DNS-01 와일드카드 발급). 다른 곳(예: 카페24)에서 산 도메인은 그곳에서 네임서버만 Cloudflare 것으로 바꾼다.
- Cloudflare API 토큰은 그 도메인 하나에 `영역(Zone): 읽기`, `DNS: 편집` 두 권한만 준다. 만료는 두지 않는다(자동 갱신에 계속 쓴다).
- VM IP는 저장소·문서·그림에 적지 않는다. 맥의 `~/.ssh/config`(`deploy/prod.sh init`이 만든다)와 Cloudflare에만 둔다.

## 순서

### 1. VM과 DNS
1. 엘리스 클라우드에서 C-4 VM(Ubuntu)을 만든다. 방화벽 규칙에서 들어오는 포트는 22(내 IP만), 80, 443만 연다(엘리스 기본 규칙은 22 말고 모두 DROP이라 80·443을 더해야 한다). 6443(쿠버네티스 API)은 열지 않는다.
2. 맥에서 처음 한 번 `deploy/prod.sh init <VM 유저>@<공인 IP>`를 실행한다. VM 비밀번호를 두 번 묻는다(키 등록, sudo 설정).
   - 키 `~/.ssh/k8slab`를 만들고, `~/.ssh/config`에 별칭 `k8slab-vm`을 추가하고, VM에 공개키와 비밀번호 없는 `sudo`(`/etc/sudoers.d/90-<유저>`)를 넣는다. 스크립트가 SSH로 k3s를 설치하기 때문이다.
   - 이어서 아래 2단계(`setup`)까지 한다. 이미 된 단계는 건너뛴다.
3. 이후 스크립트는 별칭 `k8slab-vm`으로 VM을 찾는다(다르면 `VM_HOST=`로 지정).
4. Cloudflare에 A 레코드 두 개를 만든다. 콘솔 호스트 → VM 공인 IP, `*.{노트북 도메인}` → VM 공인 IP. 프록시는 끈다(DNS only, 회색 구름). 새 레코드는 기본이 프록시라 바꿔야 한다. 켜면 Cloudflare 인증서가 대신 나간다.

### 2. 클러스터 준비 (맥에서)
```sh
deploy/prod.sh setup   # init이 이미 했다면 건너뛴다. release도 kubeconfig가 없으면 이것부터 한다
```
- VM에 k3s를 설치하고(같은 버전이면 건너뜀), kubeconfig를 `~/.kube/k8slab-prod.yaml`(컨텍스트 `k8slab-prod`)로 가져오고, SSH 터널을 연다.
- k3s는 로컬 k3d와 같은 버전(v1.35.5)이다. Traefik, NetworkPolicy(kube-router), local-path가 들어 있다.
- 6443을 열지 않으므로 맥의 `127.0.0.1:6443` → VM의 `127.0.0.1:6443` 터널로 붙는다. 맥을 재시작했거나 끊겼으면 `deploy/prod.sh tunnel`.
- 직접 `kubectl`을 쓸 때는 `export KUBECONFIG=~/.kube/config:~/.kube/k8slab-prod.yaml` 뒤 모든 명령에 `--context k8slab-prod`를 붙인다. 현재 컨텍스트는 바꾸지 않는다.

### 3. 배포 (맥에서)
```sh
CLOUDFLARE_API_TOKEN=<토큰> deploy/prod.sh release   # 태그를 빼면 현재 커밋의 짧은 해시
```
- 순서: overlay의 `newTag`를 이 태그로 바꿈 → 값 확인 → 터널 확인(처음이면 `setup`) → 두 이미지를 linux/amd64로 빌드해 VM의 k3s에 넣음(`docker save | ssh … k3s ctr images import`, VM에 이미 있으면 건너뜀) → `deploy/install.sh prod k8slab-prod`.
- `backend/`·`console/`에 커밋하지 않은 변경이 있으면 멈춘다(태그가 어느 커밋인지 알 수 있게). 바뀐 `newTag`는 배포 뒤 커밋한다.
- 같은 태그는 다시 빌드하지 않는다. 고친 것은 커밋한 뒤 다시 실행한다(새 해시가 새 태그가 된다).
- VM 디스크가 85%를 넘으면 kubelet이 쓰지 않는 이미지를 지운다. 지금 쓰는 태그가 지워져 Pod가 이미지를 못 받으면 같은 명령을 다시 실행한다.
- `CLOUDFLARE_API_TOKEN`은 처음에만 필요하다. 클러스터에 Secret으로 남는다.
- 처음 설치는 Quota 준비(약 5분)와 노트북 이미지 받기(약 3분) 때문에 10분쯤 걸린다.
- 콘솔 호스트·노트북 도메인·`dnsNames`, 두 이미지 태그가 서로 어긋나거나 `CHANGE_ME`·`example.com`이 남아 있으면 설치 전에 멈춘다(`deploy/lib/prod-values.sh`).
- 설정 실수로 Let's Encrypt 발급 한도(같은 이름 주 5회)를 쓰지 않으려면, 처음에는 `tls.yaml`의 `server`를 staging(`https://acme-staging-v02.api.letsencrypt.org/directory`)으로 두고 발급을 확인한 뒤 바꾼다. 바꾼 뒤에는 `kubectl --context k8slab-prod -n kube-system delete secret k8slab-tls`로 다시 받게 한다.
- 인증서 확인: `kubectl --context k8slab-prod -n kube-system get certificate k8slab-tls`(READY True까지 1~2분).

### 4. 확인
- `https://{콘솔 호스트}`에서 가입 → 로그인 → workspace 만들기 → "실행 중" → 열기(JupyterLab이 `https://w….{노트북 도메인}`으로 열림).
- `http://{콘솔 호스트}`가 HTTPS로 넘어가는지 본다.
- 중지·시작, 사용량 화면에 금액이 쌓이는지 본다.
- `kubectl --context k8slab-prod -n k8slab-system rollout restart deploy/operator` 뒤에도 workspace 상태가 그대로인지 본다.
- **방문자 IP가 따로 잡히는지** 본다. 시도 제한이 IP별로 세기 때문이다(`docs/045-api-auth-trial-and-rate-limit/spec.md` "클라이언트 IP").
  1. Traefik이 출발 주소를 보존하는지: `kubectl --context k8slab-prod -n kube-system get svc traefik -o jsonpath='{.spec.externalTrafficPolicy}'`가 `Local`이다. HelmChartConfig를 바꾸면 k3s가 차트를 다시 적용하므로 Traefik을 재시작하지 않아도 된다.
  2. 맥에서 `for i in $(seq 21); do curl -s -o /dev/null -w '%{http_code}\n' -X POST https://{콘솔 호스트}/api/v1/auth/trial; done`의 마지막 줄이 `429`다.
  3. 바로 휴대폰(LTE)에서 "체험하기"가 된다. 된다면 IP가 나뉘어 있다. `429`면 모든 방문자가 같은 IP로 보이는 것이니, API에 `AUTH_IP_LIMIT=200`을 넣어 한도를 올린다(이메일별 제한은 그대로 비밀번호 대입을 막는다).

## VM 끄고 켜기
비용 때문에 VM을 켜 둔 동안만 서비스를 연다. 끄기 전에 할 일은 없다.

| 켜면 저절로 되는 것 | 이유 |
|---|---|
| k3s와 모든 Pod(API·operator·콘솔·PostgreSQL·Traefik·cert-manager) | k3s 설치 스크립트가 systemd 서비스(`k3s`)로 켜 둔다. 이미지와 PVC는 VM 디스크에 남는다 |
| 끄기 전에 실행 중이던 workspace | `desiredState`가 `Running`이라 operator가 다시 띄운다. 30분 쓰지 않으면 자동으로 멈춘다 |
| 과금 | 꺼진 동안은 청구하지 않는다. 열린 구간을 마지막으로 Ready를 확인한 시각으로 닫고, 다시 Ready가 되면 새 구간을 연다 |

켠 뒤 맥에서 확인한다(1~3분).

```sh
deploy/prod.sh tunnel                                  # 터널 다시 열기(kubectl용)
kubectl --context k8slab-prod get pods -A              # 모두 Running·Completed
curl -s -o /dev/null -w '%{http_code}\n' https://k8slabs.cloud/   # 200
```

- **공인 IP가 바뀌면** 접속이 끊긴다. Cloudflare A 레코드 둘(콘솔 호스트, `*.{노트북 도메인}`)과 `~/.ssh/config`의 `k8slab-vm` 주소를 새 IP로 바꾼다.
- VM을 껐다 켠 경우는 아직 운영에서 확인하지 않았다. 처음 켤 때 위 확인을 꼭 한다.

## 업데이트
변경을 커밋한 뒤 `deploy/prod.sh release`를 실행한다.
- 스키마가 바뀌면 API의 initContainer가 새 Pod를 띄우기 전에 마이그레이션을 적용한다. 마이그레이션은 이전 코드와도 맞게(열·테이블 추가만) 쓴다. API가 잠깐 옛 버전과 새 스키마로 함께 돈다.
- operator는 `Recreate`라 몇 초 동안 멈춘다. 그동안 바뀐 것은 다시 뜬 뒤 반영된다.

### 일 집계 시간대가 바뀐 배포 (`docs/047-domain-usage-kst-day/spec.md`)
일 집계를 만든 시간대(`daily_usage_basis`)가 코드(`Asia/Seoul`)와 다르면, 새 operator의 첫 집계가 `daily_usage`를 지우고 사용 구간에서 다시 만든다. 손으로 할 일은 없다.
- 확인: operator 로그에 "일 집계를 Asia/Seoul 날짜로 다시 만들었다"가 한 번 남는다. 사용량 화면의 날짜가 한국 날짜다. workspace마다 전체 기간의 사용 시간·금액 합은 같고, 1일 한국 0~9시의 사용만 지난달에서 그달로 옮겨 간다.
- 다시 만드는 동안(operator 시작 직후 잠깐) 사용량 화면이 일부만 보일 수 있다.
- 마이그레이션(API initContainer)보다 새 operator가 먼저 뜨면 기준 테이블이 없어 집계가 에러로 끝난다. 마이그레이션이 끝나면 다음 주기(`OPERATOR_BILLING_INTERVAL_S`)에 저절로 회복한다.
- 다시 집계하는 트랜잭션은 문장 시간 제한을 스스로 5분으로 올린다(`REBUILD_STATEMENT_TIMEOUT`). 그래도 operator 로그에 집계 실패가 되풀이되면 구간이 너무 많은 것이니 상수를 올린 이미지로 다시 배포한다.
- **되돌릴 때**: 옛 이미지로 바로 되돌리지 않는다. 옛 API는 모르는 DB 리비전에서 시작하지 못하고, 기준 행이 남아 나중에 다시 올려도 다시 집계가 일어나지 않는다.
  1. `kubectl --context k8slab-prod -n k8slab-system scale deploy/operator --replicas 0`
  2. 새 이미지로 `alembic downgrade 0003`을 돌린다(API Pod에서 `kubectl exec deploy/api -c api -- alembic downgrade 0003`).
  3. 한 트랜잭션에서 `DELETE FROM daily_usage; UPDATE usage_segments SET aggregated_at = NULL WHERE aggregated_at IS NOT NULL;`
  4. 옛 이미지로 배포한다. 옛 operator가 UTC 날짜로 다시 집계한다.

## 백업
`postgres-backup` PVC에 매일(UTC 18시) `k8s_lab-<UTC 시각>.dump`가 쌓이고 7일 뒤 지워진다. 같은 디스크라 VM을 잃으면 함께 잃으므로, 중요한 시점에는 노트북으로 꺼낸다. 아래는 로컬 k3d에서 그대로 돌려 확인했다(2026-12-22).

```sh
K="kubectl --context k8slab-prod -n k8slab-system"
# 지금 바로 백업
$K create job --from=cronjob/postgres-backup backup-now
$K logs job/backup-now                         # 마지막 줄들이 파일 목록
# 꺼내기: PVC를 붙인 임시 Pod에서 복사(PostgreSQL 접속이 아니라 NetworkPolicy와 상관없다)
$K run backup-reader --restart=Never --image=postgres:17.9 --overrides='{"spec":{"securityContext":{"runAsNonRoot":true,"runAsUser":999,"seccompProfile":{"type":"RuntimeDefault"}},"containers":[{"name":"backup-reader","image":"postgres:17.9","command":["sleep","600"],"securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}},"volumeMounts":[{"name":"b","mountPath":"/backup"}]}],"volumes":[{"name":"b","persistentVolumeClaim":{"claimName":"postgres-backup"}}]}}'
$K wait --for=condition=Ready pod/backup-reader
kubectl --context k8slab-prod cp k8slab-system/backup-reader:/backup/<파일> ./<파일>
$K delete pod backup-reader
```

복원은 API·operator를 멈추고 PostgreSQL Pod 안의 소켓으로 한다.

```sh
$K scale deploy/api deploy/operator --replicas=0
$K exec -i postgres-0 -- pg_restore --clean --if-exists -U k8s_lab -d k8s_lab < ./<파일>
$K scale deploy/api deploy/operator --replicas=1
```

- **복원은 DB만 되돌린다.** `Tenant`·`Workspace` CR은 클러스터에 그대로 있다. 백업 뒤 가입한 유저의 `Tenant`는 주인 없이 남으므로 손으로 지운다(로컬 확인에서 실제로 남았다). 백업 뒤에 쌓인 사용 구간도 사라진다(그 시간은 청구되지 않는다).

## 로컬에서 같은 매니페스트 확인
```sh
deploy/install.sh local   # k3d 클러스터 k8s-lab-app(호스트 8081·8443)을 만들고 이미지를 빌드해 넣는다
```
- 개발용 클러스터 `k8s-lab`과 따로 돈다. 현재 컨텍스트를 바꾸지 않는다. 다 쓰면 `k3d cluster delete k8s-lab-app`.
- 콘솔은 `http://k8slab.127.0.0.1.sslip.io:8081`이다. TLS는 넣지 않는다(prod의 `tls.yaml`은 Let's Encrypt가 필요하다).
- 이미지 태그가 `dev`로 같아 apply만으로는 Pod가 바뀌지 않으므로, 스크립트가 api·operator·console을 `rollout restart` 한다.
- 일 집계 주기는 15초다(`overlays/local/operator.env`, prod는 300초). E2E 연기 테스트가 사용량을 1분 안에 보게 하려는 것이다.
- 배포 전 확인은 이 클러스터에 `cd console && npm run e2e`를 돌린다(`docs/getting-started.md` "E2E 연기 테스트").

## 지켜야 할 것
- **Traefik access log를 켜지 않는다.** 노트북을 여는 URL에 `?token=`이 실려 로그에 남는다.
- **Secret `k8slab-db`·`k8slab-api`를 지우거나 바꾸지 않는다.** DB 비밀번호는 데이터 폴더에 이미 들어가 있어 바꾸면 접속이 끊기고, JWT 키를 바꾸면 발급된 토큰이 모두 무효가 된다.
- **operator를 두 개 띄우지 않는다.** 노트북에서 `uv run python -m kopf ...`로 운영 클러스터에 붙이지 않는다.
- 상시 공개 링크는 두지 않는다(`docs/roadmap.md` 8단계). 시연이 끝나면 VM을 멈춘다.

## 유저에게 열기 전에 남은 것
- **노트북끼리의 cookie tossing**: 모든 노트북이 같은 상위 도메인(`{노트북 도메인}`) 아래에 있어, 한 노트북의 페이지가 상위 도메인에 쿠키를 심으면 다른 노트북 요청에도 실린다. 보유 도메인을 써서 sslip.io를 함께 쓰는 제3자는 빠졌지만 유저끼리는 남는다. JupyterLab의 `_xsrf` 쿠키가 영향을 받는지 확인하지 않았다(`docs/013-domain-workspace-notebook/spec.md` "확인 필요").
- **operator 쓰기를 `user-*` 네임스페이스로 제한하는 ValidatingAdmissionPolicy**: 하지 않았다(같은 문서 "확인 필요").
- **HSTS와 콘솔 보안 헤더**(`X-Frame-Options`, CSP 등): 넣지 않았다. HTTP→HTTPS 이동만 있다.

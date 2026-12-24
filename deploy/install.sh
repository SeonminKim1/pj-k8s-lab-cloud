#!/usr/bin/env bash
# 플랫폼 전체(CRD, 권한, PostgreSQL, API, operator, 콘솔)를 클러스터에 배포한다. 여러 번 실행해도 결과가 같다.
#
#   deploy/install.sh local                # 로컬 k3d 클러스터 k8s-lab-app에 배포(이미지를 로컬에서 빌드해 넣는다)
#   deploy/install.sh prod <kube-context>  # VM의 k3s에 배포(이미지는 deploy/prod.sh가 VM에 넣는다, docs/deploy.md)
#
# 1. (local) k3d 클러스터가 없으면 만들고 이미지를 빌드해 넣는다. (prod) 바꾸지 않은 값이 있거나 여러 곳에 적은 값이 서로 다르면 멈춘다(deploy/lib/prod-values.sh).
# 2. CRD·권한을 apply하고 Quota 컨트롤러가 workspace 개수를 셀 때까지 기다린다(deploy/lib/quota.sh).
# 3. (prod) cert-manager를 설치하고 Cloudflare API 토큰 Secret을 만든다(환경 변수 CLOUDFLARE_API_TOKEN).
# 4. Secret(DB 비밀번호, JWT 키)이 없으면 랜덤으로 만든다. 이미 있으면 그대로 둔다(바꾸면 DB 접속·발급된 토큰이 깨진다).
# 5. 노트북 이미지를 미리 받는다(첫 받기가 3분쯤 걸려 첫 workspace가 늦게 뜨지 않게).
# 6. 앱 매니페스트(deploy/app/overlays/<환경>)를 apply하고 rollout을 기다린다. (local) 이미지 태그가 dev로 같으므로 api·operator·console을 다시 띄운다.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${DEPLOY_DIR}/.." && pwd)"
TEMPLATES_PY="${ROOT_DIR}/backend/src/services/workspace_templates.py"
CERT_MANAGER_VERSION="v1.22.0"
NS="k8slab-system"
LOCAL_CLUSTER="k8s-lab-app"
# shellcheck source=lib/quota.sh
source "${DEPLOY_DIR}/lib/quota.sh"
# shellcheck source=lib/prod-values.sh
source "${DEPLOY_DIR}/lib/prod-values.sh"

usage() {
  echo "사용법: $0 local | $0 prod <kube-context>" >&2
  exit 1
}

ENV_NAME="${1:-}"
case "${ENV_NAME}" in
  local)
    CONTEXT="k3d-${LOCAL_CLUSTER}"
    ;;
  prod)
    CONTEXT="${2:-}"
    [[ -n "${CONTEXT}" ]] || usage
    ;;
  *) usage ;;
esac
OVERLAY="${DEPLOY_DIR}/app/overlays/${ENV_NAME}"
# 모든 명령에 컨텍스트를 붙인다: 현재 컨텍스트가 바뀌어도 다른 클러스터에 설치하지 않는다.
KUBECTL=(kubectl --context "${CONTEXT}")

# 1. 환경 준비
if [[ "${ENV_NAME}" == local ]]; then
  if ! k3d cluster get "${LOCAL_CLUSTER}" >/dev/null 2>&1; then
    echo "k3d 클러스터 ${LOCAL_CLUSTER}를 만듭니다."
    # 개발용 클러스터 k8s-lab(8080)과 함께 띄울 수 있게 포트를 다르게 둔다(overlays/local/operator.env와 같게).
    # 현재 컨텍스트는 바꾸지 않는다(개발용 k8s-lab 테스트가 컨텍스트를 보고 멈추지 않게).
    k3d cluster create "${LOCAL_CLUSTER}" -p "8081:80@loadbalancer" -p "8443:443@loadbalancer" \
      --kubeconfig-switch-context=false
  fi
  docker build -t k8slab-backend:dev "${ROOT_DIR}/backend"
  docker build -t k8slab-console:dev "${ROOT_DIR}/console"
  k3d image import -c "${LOCAL_CLUSTER}" k8slab-backend:dev k8slab-console:dev
else
  check_prod_values "${OVERLAY}"
fi

# 2. CRD, 권한, Quota 준비
"${KUBECTL[@]}" apply -f "${DEPLOY_DIR}/crds/"
"${KUBECTL[@]}" wait --for=condition=Established --timeout=60s \
  crd/tenants.k8slab.io crd/workspaces.k8slab.io
"${KUBECTL[@]}" apply -f "${DEPLOY_DIR}/rbac/"
wait_for_workspace_quota

# 3. cert-manager
if [[ "${ENV_NAME}" == prod ]]; then
  "${KUBECTL[@]}" apply -f "https://github.com/cert-manager/cert-manager/releases/download/${CERT_MANAGER_VERSION}/cert-manager.yaml"
  "${KUBECTL[@]}" -n cert-manager rollout status deploy/cert-manager deploy/cert-manager-webhook \
    deploy/cert-manager-cainjector --timeout=300s
  if ! "${KUBECTL[@]}" -n cert-manager get secret cloudflare-api-token >/dev/null 2>&1; then
    : "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN(Zone DNS 편집 권한)을 지정하세요}"
    "${KUBECTL[@]}" -n cert-manager create secret generic cloudflare-api-token \
      --from-literal=api-token="${CLOUDFLARE_API_TOKEN}"
  fi
fi

# 4. Secret(없을 때만 만든다). 값은 화면에 찍지 않는다.
if ! "${KUBECTL[@]}" -n "${NS}" get secret k8slab-db >/dev/null 2>&1; then
  db_password="$(openssl rand -hex 24)"
  "${KUBECTL[@]}" -n "${NS}" create secret generic k8slab-db \
    --from-literal=POSTGRES_PASSWORD="${db_password}" \
    --from-literal=DATABASE_URL="postgresql+psycopg://k8s_lab:${db_password}@postgres:5432/k8s_lab"
fi
if ! "${KUBECTL[@]}" -n "${NS}" get secret k8slab-api >/dev/null 2>&1; then
  "${KUBECTL[@]}" -n "${NS}" create secret generic k8slab-api \
    --from-literal=JWT_SECRET_KEY="$(openssl rand -hex 32)"
fi

# 5. 노트북 이미지 미리 받기: 그 이미지로 바로 끝나는 Job을 돌린다(노드가 하나라 그 노드에 받힌다).
notebook_image="$(sed -n 's/^NOTEBOOK_IMAGE = "\(.*\)"$/\1/p' "${TEMPLATES_PY}")"
[[ -n "${notebook_image}" ]] || { echo "${TEMPLATES_PY}에서 NOTEBOOK_IMAGE를 찾지 못했습니다." >&2; exit 1; }
echo "노트북 이미지 ${notebook_image}를 받습니다(처음이면 몇 분 걸립니다)."
"${KUBECTL[@]}" -n "${NS}" delete job notebook-image-pull --ignore-not-found >/dev/null
"${KUBECTL[@]}" -n "${NS}" apply -f - <<YAML
apiVersion: batch/v1
kind: Job
metadata:
  name: notebook-image-pull
spec:
  ttlSecondsAfterFinished: 600
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: pull
          image: ${notebook_image}
          command: ["true"]
          resources:
            requests: {cpu: 10m, memory: 16Mi}
            limits: {memory: 64Mi}
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: [ALL]
YAML
"${KUBECTL[@]}" -n "${NS}" wait --for=condition=complete job/notebook-image-pull --timeout=900s

# 6. 앱
"${KUBECTL[@]}" apply -k "${OVERLAY}"
if [[ "${ENV_NAME}" == local ]]; then
  # local은 태그가 dev로 같아 apply만으로는 Pod가 바뀌지 않는다. 방금 넣은 이미지로 다시 띄운다.
  "${KUBECTL[@]}" -n "${NS}" rollout restart deploy/api deploy/operator deploy/console
fi
"${KUBECTL[@]}" -n "${NS}" rollout status statefulset/postgres --timeout=300s
for deploy in api operator console; do
  "${KUBECTL[@]}" -n "${NS}" rollout status "deploy/${deploy}" --timeout=300s
done
host="$("${KUBECTL[@]}" -n "${NS}" get ingress console -o jsonpath='{.spec.rules[0].host}')"
if [[ "${ENV_NAME}" == local ]]; then
  echo "배포를 마쳤습니다: http://${host}:8081"
else
  echo "배포를 마쳤습니다: https://${host} (인증서 발급 확인: kubectl --context ${CONTEXT} -n kube-system get certificate k8slab-tls)"
fi

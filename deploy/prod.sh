#!/usr/bin/env bash
# 운영 VM 배포를 맥에서 명령 하나로 한다. 여러 번 실행해도 결과가 같다(docs/deploy.md).
#
#   deploy/prod.sh init <유저@IP>  # 처음 한 번: SSH 키·별칭 만들기, 키 등록·비밀번호 없는 sudo(VM 비밀번호를 두 번 묻는다) → setup
#   deploy/prod.sh setup           # VM에 k3s 설치(같은 버전이면 건너뜀) → kubeconfig 가져오기 → 터널
#   deploy/prod.sh release [태그]  # (setup 전이면 setup) → overlay 태그 바꾸기 → 값 확인 → 이미지 빌드·VM에 넣기(이미 있으면 건너뜀) → deploy/install.sh prod
#                                  # 태그를 빼면 현재 커밋의 짧은 해시를 쓴다
#   deploy/prod.sh tunnel          # 터널만 다시 연다(맥 재시작·연결 끊김 뒤)
#
# VM은 ~/.ssh/config의 Host 별칭 k8slab-vm으로 찾는다(다르면 VM_HOST=<별칭 또는 user@IP>). VM 유저는 비밀번호 없이 sudo를 쓸 수 있어야 한다.
# 6443(쿠버네티스 API)은 인터넷에 열지 않고 SSH 터널(맥 127.0.0.1:6443 → VM 127.0.0.1:6443)로 붙는다.
# 이미지는 레지스트리를 거치지 않는다. 맥에서 linux/amd64로 빌드해 SSH로 VM의 k3s(containerd)에 바로 넣는다.
# release 순서: newTag 바꾸기 → 값 확인 → 터널 → 이미지(VM에 없을 때만) → install.sh. 처음 release에는 CLOUDFLARE_API_TOKEN이 필요하다(deploy/install.sh가 Secret으로 만든 뒤에는 필요 없다).
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "${DEPLOY_DIR}")"
OVERLAY_KUSTOMIZATION="${DEPLOY_DIR}/app/overlays/prod/kustomization.yaml"
HOST="${VM_HOST:-k8slab-vm}"
K3S_VERSION="v1.35.5+k3s1" # 로컬 k3d와 같은 버전
CONTEXT="k8slab-prod"
KUBECONFIG_FILE="${HOME}/.kube/${CONTEXT}.yaml"
PORT=6443
SSH_KEY="${HOME}/.ssh/k8slab"
SSH_CONFIG="${HOME}/.ssh/config"
# shellcheck source=lib/prod-values.sh
source "${DEPLOY_DIR}/lib/prod-values.sh"

usage() {
  echo "사용법: $0 init <유저@IP> | $0 setup | $0 release [태그] | $0 tunnel" >&2
  exit 1
}

kubectl_prod() {
  KUBECONFIG="${KUBECONFIG_FILE}" kubectl --context "${CONTEXT}" "$@"
}

# 비밀번호 접속만 되는 VM을 키 접속·비밀번호 없는 sudo로 바꾼다. 이미 된 단계는 건너뛴다.
bootstrap_ssh() {
  local addr="$1"
  [[ "${addr}" == *@* ]] || usage
  mkdir -p "${HOME}/.ssh" && chmod 700 "${HOME}/.ssh"
  if [[ ! -f "${SSH_KEY}" ]]; then
    echo "==> SSH 키 ${SSH_KEY} 만들기"
    ssh-keygen -q -t ed25519 -N "" -C "k8slab-deploy" -f "${SSH_KEY}"
  fi
  if ! grep -qE "^Host[[:space:]]+${HOST}\$" "${SSH_CONFIG}" 2>/dev/null; then
    echo "==> ${SSH_CONFIG}에 별칭 ${HOST} 추가"
    printf '\nHost %s\n  HostName %s\n  User %s\n  IdentityFile %s\n  IdentitiesOnly yes\n' \
      "${HOST}" "${addr#*@}" "${addr%@*}" "${SSH_KEY}" >>"${SSH_CONFIG}"
    chmod 600 "${SSH_CONFIG}"
  fi
  if ! ssh -o BatchMode=yes -o ConnectTimeout=10 "${HOST}" true 2>/dev/null; then
    echo "==> VM에 공개키 등록(VM 비밀번호 입력)"
    ssh-copy-id -i "${SSH_KEY}.pub" -o StrictHostKeyChecking=accept-new "${addr}"
    ssh -o BatchMode=yes "${HOST}" true || { echo "키로 접속하지 못했습니다(${SSH_CONFIG}의 ${HOST} 확인)." >&2; exit 1; }
  fi
  if ! ssh "${HOST}" sudo -n true 2>/dev/null; then
    echo "==> 비밀번호 없는 sudo 설정(VM 비밀번호 입력)"
    # visudo로 문법을 확인한 뒤에만 넣는다(잘못된 sudoers는 sudo 전체를 막는다).
    ssh -t "${HOST}" 'f=$(mktemp) && echo "$USER ALL=(ALL) NOPASSWD:ALL" >"$f" && sudo visudo -cf "$f" >/dev/null && sudo install -m 440 -o root -g root "$f" "/etc/sudoers.d/90-$USER"; rm -f "$f"'
  fi
}

install_k3s() {
  if ! ssh "${HOST}" sudo -n true 2>/dev/null; then
    echo "${HOST}에 접속하지 못했거나 비밀번호 없는 sudo가 안 됩니다." >&2
    echo "접속은 되는데 sudo가 문제라면 VM에서 아래를 한 번 실행하세요." >&2
    echo "  echo \"\$USER ALL=(ALL) NOPASSWD:ALL\" | sudo tee /etc/sudoers.d/90-\$USER && sudo chmod 440 /etc/sudoers.d/90-\$USER" >&2
    exit 1
  fi
  echo "==> k3s ${K3S_VERSION} 설치(같은 버전이 있으면 건너뜀)"
  ssh "${HOST}" bash -s <<EOF
set -euo pipefail
if [ "\$(k3s --version 2>/dev/null | awk 'NR==1{print \$3}')" = "${K3S_VERSION}" ]; then
  echo "이미 ${K3S_VERSION}입니다."
else
  curl -sfL https://get.k3s.io | INSTALL_K3S_VERSION="${K3S_VERSION}" sh -
fi
for _ in \$(seq 60); do
  sudo k3s kubectl get nodes --no-headers 2>/dev/null | grep ' Ready ' >/dev/null && { echo "노드 Ready"; exit 0; }
  sleep 5
done
echo "5분 안에 노드가 Ready가 되지 않았습니다." >&2
exit 1
EOF
}

fetch_kubeconfig() {
  echo "==> kubeconfig를 ${KUBECONFIG_FILE}에 저장(이름 default → ${CONTEXT})"
  mkdir -p "$(dirname "${KUBECONFIG_FILE}")"
  local tmp
  tmp="$(mktemp)"
  trap 'rm -f "${tmp}"; trap - RETURN' RETURN # 한 번만 돌게 지운다(안 지우면 다음 함수 반환 때 다시 돌아 tmp가 없다고 멈춘다)
  # root만 읽을 수 있는 파일이라 scp 대신 sudo cat. 클러스터 관리자 인증서가 들어 있어 600으로 둔다.
  # 이름 필드(name·cluster·user·current-context)의 default만 바꾼다.
  ssh "${HOST}" sudo cat /etc/rancher/k3s/k3s.yaml |
    sed -E "s/^([[:space:]-]*(name|cluster|user|current-context): )default\$/\1${CONTEXT}/" >"${tmp}"
  chmod 600 "${tmp}"
  mv "${tmp}" "${KUBECONFIG_FILE}"
}

open_tunnel() {
  [[ -f "${KUBECONFIG_FILE}" ]] || { echo "${KUBECONFIG_FILE}이 없습니다. 먼저 $0 setup을 실행하세요." >&2; exit 1; }
  if ! nc -z 127.0.0.1 "${PORT}" 2>/dev/null; then
    echo "==> SSH 터널 127.0.0.1:${PORT} → ${HOST}"
    ssh -fN -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L "${PORT}:127.0.0.1:${PORT}" "${HOST}" ||
      { echo "터널을 열지 못했습니다(${HOST} 접속 또는 맥의 ${PORT} 포트 확인)." >&2; exit 1; }
  fi
  # 6443을 다른 프로그램이 쓰고 있었다면 여기서 실패한다.
  if ! kubectl_prod --request-timeout=10s get nodes >/dev/null; then
    echo "터널로 클러스터에 붙지 못했습니다. 'lsof -iTCP:${PORT} -sTCP:LISTEN'으로 ${PORT}를 쓰는 프로세스를 확인하세요." >&2
    exit 1
  fi
  echo "==> ${CONTEXT} 연결됨"
}

# 같은 태그는 다시 빌드하지 않는다(태그 = 커밋). 고친 것은 새 커밋·새 태그로 넣는다.
ship_images() {
  local tag="$1" name image revision
  # 태그가 어느 커밋인지 알 수 있게, 커밋하지 않은 변경이 있으면 멈추고 커밋을 이미지 라벨로 남긴다.
  if [[ -n "$(git -C "${ROOT_DIR}" status --porcelain -- backend console)" ]]; then
    echo "backend/·console/에 커밋하지 않은 변경이 있습니다. 커밋한 뒤 다시 실행하세요." >&2
    exit 1
  fi
  revision="$(git -C "${ROOT_DIR}" rev-parse HEAD)"
  for name in backend console; do
    image="k8slab-${name}:${tag}"
    # 태그 없는 이름은 docker.io/library/로 저장된다. kubelet은 태그가 latest가 아니면 IfNotPresent라 이 이미지를 그대로 쓴다.
    if ssh "${HOST}" sudo k3s ctr -n k8s.io images ls -q "name==docker.io/library/${image}" | grep -q .; then
      echo "==> ${image}는 VM에 이미 있습니다."
      continue
    fi
    echo "==> ${image} 빌드(linux/amd64)"
    # provenance를 끄면 이미지 하나만 저장돼 ctr import가 빠진 블롭을 찾지 않는다.
    docker buildx build --platform linux/amd64 --provenance=false --load \
      --label "org.opencontainers.image.revision=${revision}" \
      -t "${image}" "${ROOT_DIR}/${name}"
    echo "==> ${image}를 VM에 넣기"
    docker save "${image}" | gzip -1 | ssh "${HOST}" "gunzip | sudo k3s ctr -n k8s.io images import -"
  done
}

set_overlay_tag() {
  local tag="$1"
  echo "==> overlay 이미지 태그를 ${tag}로 바꿉니다(커밋해 두세요)."
  sed -i '' -E "s/^([[:space:]]*newTag:).*/\1 ${tag}/" "${OVERLAY_KUSTOMIZATION}"
}

setup() {
  install_k3s
  fetch_kubeconfig
  open_tunnel
}

case "${1:-}" in
  init)
    [[ $# -eq 2 ]] || usage
    bootstrap_ssh "$2"
    setup
    echo "다음: $0 release"
    ;;
  setup)
    [[ $# -eq 1 ]] || usage
    setup
    echo "다음: $0 release"
    ;;
  tunnel)
    [[ $# -eq 1 ]] || usage
    open_tunnel
    ;;
  release)
    [[ $# -le 2 ]] || usage
    tag="${2:-$(git -C "${ROOT_DIR}" rev-parse --short HEAD)}"
    [[ "${tag}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ && "${tag}" != latest ]] || usage
    set_overlay_tag "${tag}"
    check_prod_values "${DEPLOY_DIR}/app/overlays/prod" # 몇 분 걸리는 빌드 전에 값부터 본다
    if [[ -f "${KUBECONFIG_FILE}" ]]; then open_tunnel; else setup; fi
    ship_images "${tag}"
    KUBECONFIG="${KUBECONFIG_FILE}" "${DEPLOY_DIR}/install.sh" prod "${CONTEXT}"
    ;;
  *) usage ;;
esac

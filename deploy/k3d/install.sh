#!/usr/bin/env bash
# 로컬 k3d 클러스터에 CRD와 API 권한을 설치한다. 여러 번 실행해도 결과가 같다.
#
# 1. k3d 클러스터 k8s-lab이 없으면 만든다.
# 2. kubectl 컨텍스트가 k3d-k8s-lab이 아니면 멈춘다(다른 클러스터에 설치하지 않게).
# 3. CRD를 apply하고 Established까지 기다린다.
# 4. API 권한을 apply한다.
# 5. Quota 컨트롤러가 count/workspaces.k8slab.io를 셀 수 있을 때까지 기다린다.
#    CRD를 처음 설치한 뒤 몇 분 동안은 그 리소스를 세는 Quota가 있는 네임스페이스에서
#    생성이 "status unknown for quota"로 거절된다(k3s v1.35 실측 2분 40초~4분 50초).
# 6. 노트북 이미지를 모든 노드에 미리 받는다. 첫 받기가 약 2분 40초(실측 157초)라 클러스터 테스트의
#    생성 → Running 상한(180초)에 여유가 거의 없다. 이미지 이름은 코드의 `NOTEBOOK_IMAGE` 하나에서 읽는다.
set -euo pipefail

CLUSTER="k8s-lab"
CONTEXT="k3d-${CLUSTER}"
DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# 실행마다 다른 이름이다. 같은 이름이면 지난 실행의 네임스페이스가 지워질 때까지(수십 초) 기다려야 한다.
PROBE_LABEL="k8slab.io/quota-probe=true"
PROBE_NAMESPACE="k8slab-quota-probe-$(date +%s)-${RANDOM}"
QUOTA_RESOURCE="count/workspaces.k8slab.io"
QUOTA_WAIT_TRIES=600 # 1초 간격, 최대 10분
QUOTA_WAIT_INTERVAL_S=1
TEMPLATES_PY="${DEPLOY_DIR}/../backend/src/services/workspace_templates.py"

# 1. 클러스터
if ! k3d cluster get "${CLUSTER}" >/dev/null 2>&1; then
  echo "k3d 클러스터 ${CLUSTER}를 만듭니다."
  # 노트북 접속(Ingress)을 호스트 8080으로 연다. 기본 operator 설정(WORKSPACE_URL_PORT=8080)과 같다.
  k3d cluster create "${CLUSTER}" -p "8080:80@loadbalancer"
fi

# 2. 컨텍스트
current_context="$(kubectl config current-context)"
if [[ "${current_context}" != "${CONTEXT}" ]]; then
  echo "현재 컨텍스트가 ${current_context}입니다. ${CONTEXT}에서만 설치합니다." >&2
  echo "kubectl config use-context ${CONTEXT} 후 다시 실행하세요." >&2
  exit 1
fi

# 3. CRD
kubectl apply -f "${DEPLOY_DIR}/crds/"
kubectl wait --for=condition=Established --timeout=60s \
  crd/tenants.k8slab.io crd/workspaces.k8slab.io

# 4. 권한
kubectl apply -f "${DEPLOY_DIR}/rbac/"

# 5. Quota 준비 확인: 임시 네임스페이스에 Quota를 만들고 status.used에 리소스가 생기기를 기다린다.
# 지난 실행이 중간에 끝나 남긴 확인용 네임스페이스는 지우되 기다리지 않는다.
kubectl delete namespace -l "${PROBE_LABEL}" --wait=false >/dev/null 2>&1 || true
kubectl apply -f - <<YAML
apiVersion: v1
kind: Namespace
metadata:
  name: ${PROBE_NAMESPACE}
  labels:
    ${PROBE_LABEL%%=*}: "${PROBE_LABEL#*=}"
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: probe
  namespace: ${PROBE_NAMESPACE}
spec:
  hard:
    ${QUOTA_RESOURCE}: "1"
YAML

echo "Quota 컨트롤러가 ${QUOTA_RESOURCE}를 셀 때까지 기다립니다(처음 설치면 몇 분 걸립니다)."
ready=false
for ((i = 1; i <= QUOTA_WAIT_TRIES; i++)); do
  # 일시적인 조회 실패는 다음 시도에서 다시 본다(set -e로 끝나지 않게).
  used="$(kubectl get resourcequota probe -n "${PROBE_NAMESPACE}" -o jsonpath='{.status.used}' 2>/dev/null || true)"
  if [[ "${used}" == *"${QUOTA_RESOURCE}"* ]]; then
    ready=true
    break
  fi
  sleep "${QUOTA_WAIT_INTERVAL_S}"
done
kubectl delete namespace "${PROBE_NAMESPACE}" --wait=false >/dev/null

if [[ "${ready}" != true ]]; then
  echo "Quota 컨트롤러가 10분 안에 ${QUOTA_RESOURCE}를 세지 않았습니다. 잠시 뒤 다시 실행하세요." >&2
  exit 1
fi

# 6. 노트북 이미지 미리 받기(이미 있으면 바로 끝난다).
notebook_image="$(sed -n 's/^NOTEBOOK_IMAGE = "\(.*\)"$/\1/p' "${TEMPLATES_PY}")"
if [[ -z "${notebook_image}" ]]; then
  echo "${TEMPLATES_PY}에서 NOTEBOOK_IMAGE를 찾지 못했습니다." >&2
  exit 1
fi
nodes="$(docker ps --filter "label=k3d.cluster=${CLUSTER}" --filter "label=k3d.role=server" --format '{{.Names}}')
$(docker ps --filter "label=k3d.cluster=${CLUSTER}" --filter "label=k3d.role=agent" --format '{{.Names}}')"
for node in ${nodes}; do
  echo "${node}에 ${notebook_image}를 받습니다(처음이면 몇 분 걸립니다)."
  docker exec "${node}" crictl pull "${notebook_image}" >/dev/null
done
echo "설치를 마쳤습니다."

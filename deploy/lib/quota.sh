# Quota 컨트롤러가 count/workspaces.k8slab.io를 셀 수 있을 때까지 기다린다(source해서 쓴다).
# CRD를 처음 설치한 뒤 몇 분 동안은 그 리소스를 세는 Quota가 있는 네임스페이스에서
# 생성이 "status unknown for quota"로 거절된다(k3s v1.35 실측 2분 40초~4분 50초).
# 임시 네임스페이스에 Quota를 만들고 status.used에 리소스가 생기기를 기다린다.
# 호출하는 쪽이 배열 KUBECTL(예: (kubectl --context X))을 정해 둔다.

wait_for_workspace_quota() {
  local probe_label="k8slab.io/quota-probe=true"
  # 실행마다 다른 이름이다. 같은 이름이면 지난 실행의 네임스페이스가 지워질 때까지(수십 초) 기다려야 한다.
  local probe_namespace="k8slab-quota-probe-$(date +%s)-${RANDOM}"
  local quota_resource="count/workspaces.k8slab.io"
  local tries=600 # 1초 간격, 최대 10분

  # 지난 실행이 중간에 끝나 남긴 확인용 네임스페이스는 지우되 기다리지 않는다.
  "${KUBECTL[@]}" delete namespace -l "${probe_label}" --wait=false >/dev/null 2>&1 || true
  "${KUBECTL[@]}" apply -f - <<YAML
apiVersion: v1
kind: Namespace
metadata:
  name: ${probe_namespace}
  labels:
    ${probe_label%%=*}: "${probe_label#*=}"
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: probe
  namespace: ${probe_namespace}
spec:
  hard:
    ${quota_resource}: "1"
YAML

  echo "Quota 컨트롤러가 ${quota_resource}를 셀 때까지 기다립니다(처음 설치면 몇 분 걸립니다)."
  local ready=false used i
  for ((i = 1; i <= tries; i++)); do
    # 일시적인 조회 실패는 다음 시도에서 다시 본다(set -e로 끝나지 않게).
    used="$("${KUBECTL[@]}" get resourcequota probe -n "${probe_namespace}" -o jsonpath='{.status.used}' 2>/dev/null || true)"
    if [[ "${used}" == *"${quota_resource}"* ]]; then
      ready=true
      break
    fi
    sleep 1
  done
  "${KUBECTL[@]}" delete namespace "${probe_namespace}" --wait=false >/dev/null

  if [[ "${ready}" != true ]]; then
    echo "Quota 컨트롤러가 10분 안에 ${quota_resource}를 세지 않았습니다. 잠시 뒤 다시 실행하세요." >&2
    return 1
  fi
}

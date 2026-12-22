# prod overlay의 값을 배포 전에 확인한다(source해서 쓴다). 틀리면 이유를 찍고 1을 돌려준다.
# 1. 바꾸지 않은 값(CHANGE_ME, example.com)이 없어야 한다.
# 2. 여러 곳에 적는 값이 서로 같아야 한다. 어긋나면 인증서가 다른 호스트로 나가거나 이미지가 섞인 채 배포된다.
#    - tls.yaml dnsNames = {콘솔 Ingress 호스트, *.WORKSPACE_HOST_DOMAIN}
#    - backend·console 이미지 태그가 같다

check_prod_values() {
  local overlay="$1"
  if grep -rn "CHANGE_ME\|example\.com" "${overlay}"; then
    echo "위 값을 바꾼 뒤 다시 실행하세요(docs/deploy.md \"값 정하기\")." >&2
    return 1
  fi

  local rendered console_host ws_domain dns_names expected tags
  rendered="$(kubectl kustomize "${overlay}")"
  console_host="$(sed -n 's/^  - host: //p' <<<"${rendered}")"
  ws_domain="$(sed -n 's/^  WORKSPACE_HOST_DOMAIN: //p' <<<"${rendered}")"
  # kustomize는 와일드카드를 작은따옴표로 감싸 내보낸다.
  dns_names="$(sed -n '/^  dnsNames:/,/^  [a-z]/s/^  - //p' <<<"${rendered}" | tr -d "'\"" | sort | tr '\n' ' ')"
  expected="$(printf '%s\n' "${console_host}" "*.${ws_domain}" | sort | tr '\n' ' ')"
  if [[ "${dns_names}" != "${expected}" ]]; then
    echo "tls.yaml dnsNames(${dns_names})가 콘솔 호스트·노트북 도메인(${expected})과 다릅니다." >&2
    return 1
  fi

  tags="$(sed -n 's|^[ -]*image: k8slab-[a-z]*:||p' <<<"${rendered}" | sort -u)"
  if [[ "$(wc -l <<<"${tags}" | tr -d ' ')" != 1 ]]; then
    echo "backend·console 이미지 태그가 다릅니다: $(tr '\n' ' ' <<<"${tags}")" >&2
    return 1
  fi
}

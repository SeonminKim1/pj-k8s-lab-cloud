import subprocess

from kubernetes import client

from tests.k8s.conftest import INSTALL_SCRIPT


def _run(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        args, check=False, capture_output=True, text=True, timeout=900
    )


# 설치 스크립트를 두 번 실행해도 성공한다(멱등). 처음 설치면 Quota 대기로 몇 분 걸린다.
def test_install_twice(api_client: client.ApiClient) -> None:
    for _ in range(2):
        result = _run("bash", str(INSTALL_SCRIPT))
        assert result.returncode == 0, result.stderr

    crds = client.ApiextensionsV1Api(api_client)
    for name in ("tenants.k8slab.io", "workspaces.k8slab.io"):
        conditions = crds.read_custom_resource_definition(name).status.conditions
        assert any(c.type == "Established" and c.status == "True" for c in conditions)

    result = _run("kubectl", "get", "tenants,workspaces", "-A")
    assert result.returncode == 0, result.stderr

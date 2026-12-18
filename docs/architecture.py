"""아키텍처 그림(docs/architecture/architecture.png)을 만든다.

준비: graphviz(`brew install graphviz`), `pip install diagrams`, Jupyter 로고 PNG 한 장.
실행: python docs/architecture.py docs/architecture/architecture <jupyter-logo.png>
"""
import sys

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.k8s.compute import Deploy
from diagrams.k8s.controlplane import APIServer
from diagrams.k8s.group import NS
from diagrams.k8s.network import Ing, NetworkPolicy, SVC
from diagrams.k8s.others import CRD
from diagrams.k8s.podconfig import Secret

from diagrams.k8s.rbac import RoleBinding
from diagrams.k8s.storage import PVC
from diagrams.k8s.clusterconfig import LimitRange, Quota
from diagrams.onprem.client import Users
from diagrams.onprem.database import PostgreSQL
from diagrams.onprem.network import Traefik
from diagrams.programming.framework import FastAPI, React
from diagrams.programming.language import Python

OUT = sys.argv[1]
JUPYTER = sys.argv[2]
FONT = "Apple SD Gothic Neo"

graph_attr = {"fontname": FONT, "fontsize": "22", "pad": "0.6", "nodesep": "0.7", "ranksep": "1.1", "splines": "spline"}
node_attr = {"fontname": FONT, "fontsize": "13"}
edge_attr = {"fontname": FONT, "fontsize": "11"}
cluster = {"fontname": FONT, "fontsize": "14"}

PLANNED = {"style": "dashed", "color": "gray50", "fontcolor": "gray40"}


def planned(label):
    return Edge(label=label, **PLANNED)


with Diagram(
    "k8s-lab-cloud — 멀티테넌트 JupyterLab 실습 플랫폼\n(실선: 구현 · 점선: 예정)",
    filename=OUT, outformat="png", show=False, direction="LR",
    graph_attr=graph_attr, node_attr=node_attr, edge_attr=edge_attr,
):
    users = Users("유저 (브라우저)")

    with Cluster("엘리스 클라우드 VM 1대 · k3s  (로컬: k3d)", graph_attr={**cluster, "bgcolor": "#F7F9FC"}):
        console = React("콘솔\nReact + TypeScript\n(예정)")
        traefik = Traefik("Traefik Ingress")

        with Cluster("API · 원하는 상태만 기록", graph_attr={**cluster, "bgcolor": "#EAF6F1"}):
            api = FastAPI("FastAPI\nauth · workspace\nJWT · RBAC: CR + Secret get")

        db = PostgreSQL("PostgreSQL\nusers\nusage_segments · daily_usage")

        with Cluster("Control plane", graph_attr={**cluster, "bgcolor": "#EEF2FB"}):
            apiserver = APIServer("kube-apiserver")
            crd = CRD("CRD k8slab.io/v1alpha1\nTenant · Workspace")

        with Cluster("operator · 클러스터를 원하는 상태로", graph_attr={**cluster, "bgcolor": "#FDF3E7"}):
            operator = Python("operator (kopf)\n별도 프로세스 1개\nreconcile · daemon · finalizer")

        with Cluster("namespace user-{유저 ID}  (Tenant마다)", graph_attr={**cluster, "bgcolor": "#FFFFFF"}):
            with Cluster("Tenant 하위 리소스", graph_attr={**cluster, "bgcolor": "#F4F4F4"}):
                ns = NS("Namespace")
                quota = Quota("ResourceQuota\nCPU·메모리·개수 10")
                limits = LimitRange("LimitRange")
                netpol = NetworkPolicy("NetworkPolicy\nTraefik·operator만")
                rb = RoleBinding("RoleBinding\nAPI: Secret get")
            with Cluster("Workspace 하위 리소스 (ownerReferences)", graph_attr={**cluster, "bgcolor": "#F4F4F4"}):
                pvc = PVC("PVC")
                deploy = Deploy("Deployment\nreplicas 1 / 0")
                svc = SVC("Service")
                ing = Ing("Ingress\n(예정)")
                secret = Secret("Secret\n노트북 토큰 (예정)")
                nb = Custom("JupyterLab Pod", JUPYTER)

    users >> Edge(label="HTTPS") >> console
    console >> Edge(label="REST /api/v1 (JWT)") >> api
    api >> Edge(label="users") >> db
    api >> Edge(label="CR 생성 · spec 변경 · 삭제") >> apiserver
    apiserver - crd
    apiserver >> Edge(label="Watch", color="darkorange") >> operator
    operator >> Edge(label="server-side apply · scale\nstatus 갱신", color="darkorange") >> apiserver
    operator >> Edge(label="Tenant 반영 (멱등)", color="darkorange") >> ns
    ns >> Edge(style="invis") >> quota >> Edge(style="invis") >> limits
    ns >> Edge(style="invis") >> netpol >> Edge(style="invis") >> rb
    operator >> Edge(label="Workspace 반영\nPVC·Deployment·Service", color="darkorange") >> deploy
    operator >> planned("") >> secret
    operator >> planned("사용 구간 열기·닫기") >> db
    deploy >> nb
    pvc - nb
    svc >> nb
    users >> planned("workspace URL") >> traefik >> planned("") >> ing >> planned("") >> svc
    operator >> planned("") >> ing

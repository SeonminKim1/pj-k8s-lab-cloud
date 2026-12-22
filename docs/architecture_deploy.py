"""배포 구조 그림(docs/architecture/06-deployment.png)을 만든다. 절차는 docs/deploy.md.

IP 주소는 넣지 않는다(공개 저장소). 도메인은 DNS로 누구나 볼 수 있어 넣는다.
준비: graphviz(`brew install graphviz`)
실행: uv run --with diagrams python docs/architecture_deploy.py docs/architecture
"""

import os
import sys

from diagrams import Cluster, Diagram, Edge
from diagrams.generic.network import Firewall
from diagrams.generic.storage import Storage
from diagrams.k8s.compute import Pod
from diagrams.onprem.certificates import CertManager, LetsEncrypt
from diagrams.onprem.client import Client, Users
from diagrams.onprem.network import Internet, Traefik
from diagrams.programming.framework import FastAPI
from diagrams.saas.cdn import Cloudflare

OUT_DIR = sys.argv[1]
FONT = "Apple SD Gothic Neo"
ORANGE = "darkorange"
GRAY = "gray45"


def box(label, color):
    return Cluster(label, graph_attr={"fontname": FONT, "fontsize": "14", "bgcolor": color})


with Diagram(
    "⑥ 배포 구조 — 도메인에서 VM 한 대의 k3s까지",
    filename=os.path.join(OUT_DIR, "06-deployment"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr={"fontname": FONT, "fontsize": "20", "pad": "0.5", "nodesep": "0.6", "ranksep": "0.9", "splines": "spline"},
    node_attr={"fontname": FONT, "fontsize": "13"},
    edge_attr={"fontname": FONT, "fontsize": "12"},
):
    users = Users("유저")
    mac = Client("운영자 맥\ndeploy/prod.sh")

    with box("도메인 · 인증서", "#F7F7F7"):
        cafe24 = Internet("카페24\n도메인 등록")
        dns = Cloudflare("Cloudflare DNS\nk8slabs.cloud\n*.ws.k8slabs.cloud")
        le = LetsEncrypt("Let's Encrypt")

    with box("엘리스 클라우드 — VPC · 서브넷", "#EEF2FB"):
        firewall = Firewall("고정 공인 IP · 방화벽\n80 · 443 · 22(내 IP만)")
        with box("VM C-4 (4코어 · 8GB) — k3s 단일 노드", "#FFFFFF"):
            traefik = Traefik("Traefik\nHTTPS 종료")
            certmgr = CertManager("cert-manager")
            app = FastAPI("콘솔 · API · operator\nPostgreSQL")
            nb = Pod("JupyterLab\nw….ws.k8slabs.cloud")
            disk = Storage("VM 디스크\nDB · 백업 · 노트북")

    # 왼쪽 → 오른쪽: 유저 → 도메인 → 엘리스 → VM.
    users >> Edge(label="DNS 조회", color=GRAY, style="dashed") >> dns
    cafe24 >> Edge(label="네임서버 위임", color=GRAY, style="dashed") >> dns
    dns >> Edge(label="A 레코드", color=GRAY, style="dashed") >> firewall
    users >> Edge(label="HTTPS") >> firewall
    mac >> Edge(label="SSH: 이미지 전송 · API 터널", color=GRAY) >> firewall
    firewall >> traefik
    traefik >> Edge(label="k8slabs.cloud") >> app
    traefik >> Edge(label="*.ws.k8slabs.cloud") >> nb
    app >> Edge(style="dotted") >> disk
    nb >> Edge(style="dotted") >> disk
    # cert-manager가 Cloudflare API 토큰으로 TXT 레코드를 써 소유를 증명하고(DNS-01) 인증서를 받는다.
    le >> Edge(label="와일드카드 인증서\n(DNS-01: Cloudflare API 토큰)", color=ORANGE) >> certmgr
    certmgr >> Edge(label="인증서", color=ORANGE, style="dashed", constraint="false") >> traefik

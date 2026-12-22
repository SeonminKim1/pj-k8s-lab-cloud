"""배포 구조 그림(docs/architecture/06-deployment.png)을 만든다. 절차는 docs/deploy.md.

IP 주소는 넣지 않는다(공개 저장소). 도메인은 DNS로 누구나 볼 수 있어 넣는다.
준비: graphviz(`brew install graphviz`), Jupyter 로고 PNG 한 장(docs/architecture_parts.py와 같다).
실행: uv run --with diagrams python docs/architecture_deploy.py docs/architecture <jupyter-logo.png>
"""

import os
import sys

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.generic.network import Firewall
from diagrams.k8s.storage import PV
from diagrams.onprem.certificates import CertManager, LetsEncrypt
from diagrams.onprem.client import Client, Users
from diagrams.onprem.database import PostgreSQL
from diagrams.onprem.network import Internet, Traefik
from diagrams.programming.framework import FastAPI, React
from diagrams.programming.language import Python
from diagrams.saas.cdn import Cloudflare

OUT_DIR = sys.argv[1]
JUPYTER = sys.argv[2]
FONT = "Apple SD Gothic Neo"
BOLD = "Apple SD Gothic Neo Bold"  # 중요한 이름 · 흐름

BLUE = "#3B6FD8"  # 유저 요청
GRAY = "gray50"  # DNS · 운영
ORANGE = "darkorange"  # 인증서


def box(label, color, border="#C9D3E6"):
    return Cluster(
        label,
        graph_attr={"fontname": BOLD, "fontsize": "16", "bgcolor": color, "pencolor": border, "penwidth": "1.5", "margin": "28"},
    )


with Diagram(
    "⑥ 배포 구조 — 도메인에서 VM 한 대의 k3s까지",
    filename=os.path.join(OUT_DIR, "06-deployment"),
    outformat="png",
    show=False,
    direction="LR",
    graph_attr={"fontname": BOLD, "fontsize": "22", "pad": "0.5", "nodesep": "0.6", "ranksep": "1.0", "splines": "spline"},
    node_attr={"fontname": FONT, "fontsize": "13"},
    edge_attr={"fontname": FONT, "fontsize": "13", "fontcolor": "gray30"},
):
    users = Users("유저")
    mac = Client("운영자 맥\ndeploy/prod.sh")

    with box("도메인 · 인증서", "#F7F7F7", "#D9D9D9"):
        cafe24 = Internet("카페24\n도메인 구매")
        dns = Cloudflare("Cloudflare DNS\nk8slabs.cloud\n*.ws.k8slabs.cloud", fontname=BOLD)
        le = LetsEncrypt("Let's Encrypt")

    with box("엘리스 클라우드 — VPC · 서브넷", "#EEF2FB"):
        firewall = Firewall("고정 공인 IP · 방화벽\n80 · 443 · 22(내 IP)", fontname=BOLD)
        with box("VM C-4 (Ubuntu · 4코어 · 8GB) — k3s 단일 노드", "#FFFFFF"):
            traefik = Traefik("Traefik\nHTTPS 종료", fontname=BOLD)
            certmgr = CertManager("cert-manager")
            with box("k8slab-system", "#EAF6F1", "#BFDCCF"):
                console = React("콘솔")
                api = FastAPI("API")
                operator = Python("operator")
                db = PostgreSQL("PostgreSQL")
            with box("user-{유저 ID}", "#FDF3E7", "#EBCFA8"):
                nb = Custom("JupyterLab\nw….ws.k8slabs.cloud", JUPYTER, fontname=BOLD)
            disk = PV("VM 디스크\nlocal-path")

    # 도메인: 카페24에서 사고 DNS는 Cloudflare가 맡는다.
    cafe24 >> Edge(label="네임서버", color=GRAY, style="dashed") >> dns
    users >> Edge(label="① 이름 조회", color=GRAY, style="dashed", fontname=BOLD) >> dns
    dns >> Edge(label="A 레코드 → 고정 IP", color=GRAY, style="dashed") >> firewall

    # 유저 요청: 방화벽 → Traefik이 호스트로 나눈다.
    users >> Edge(label="② HTTPS", color=BLUE, penwidth="2", fontname=BOLD, fontcolor=BLUE, fontsize="15") >> firewall
    firewall >> Edge(color=BLUE, penwidth="2") >> traefik
    traefik >> Edge(label="k8slabs.cloud", color=BLUE, fontname=BOLD, fontcolor=BLUE) >> console
    traefik >> Edge(label="k8slabs.cloud/api", color=BLUE, fontname=BOLD, fontcolor=BLUE) >> api
    traefik >> Edge(label="*.ws.k8slabs.cloud", color=BLUE, fontname=BOLD, fontcolor=BLUE) >> nb
    api >> db
    operator >> db
    console >> Edge(style="invis") >> operator  # k8slab-system을 2×2로
    db >> Edge(style="dotted", color=GRAY) >> disk
    nb >> Edge(style="dotted", color=GRAY) >> disk

    # 인증서: Cloudflare API 토큰으로 TXT 레코드를 써 소유를 증명(DNS-01)하고 받는다.
    le >> Edge(label="와일드카드 인증서\n(DNS-01 · Cloudflare 토큰)", color=ORANGE, penwidth="1.6", fontname=BOLD, fontcolor=ORANGE) >> certmgr
    certmgr >> Edge(color=ORANGE, style="dashed", constraint="false") >> traefik

    # 운영: SSH 하나로 k3s 설치 · 이미지 전송 · API 터널.
    mac >> Edge(label="SSH · 이미지 전송 · API 터널", color=GRAY) >> firewall

"""아키텍처를 관점별로 나눈 그림(docs/architecture/0N-*.png)을 만든다. 전체 그림은 docs/architecture.py.

준비: graphviz(`brew install graphviz`), `pip install diagrams`, Jupyter 로고 PNG 한 장.
실행: python docs/architecture_parts.py docs/architecture <jupyter-logo.png>
"""

import os
import sys

from diagrams import Cluster, Diagram, Edge
from diagrams.custom import Custom
from diagrams.k8s.clusterconfig import LimitRange, Quota
from diagrams.k8s.compute import Deploy, Pod
from diagrams.k8s.controlplane import APIServer
from diagrams.k8s.group import NS
from diagrams.k8s.network import Ing, NetworkPolicy, SVC
from diagrams.k8s.others import CRD
from diagrams.k8s.podconfig import Secret
from diagrams.k8s.rbac import RoleBinding, SA
from diagrams.k8s.storage import PVC
from diagrams.onprem.client import User, Users
from diagrams.onprem.database import PostgreSQL
from diagrams.onprem.network import Traefik
from diagrams.programming.framework import FastAPI, React
from diagrams.programming.language import Python

OUT_DIR = sys.argv[1]
JUPYTER = sys.argv[2]
FONT = "Apple SD Gothic Neo"

ORANGE = "darkorange"
PLANNED = {"style": "dashed", "color": "gray50", "fontcolor": "gray40"}
BLOCKED = {"color": "red3", "fontcolor": "red3", "style": "bold"}


def diagram(name, title, direction="LR"):
    return Diagram(
        title,
        filename=os.path.join(OUT_DIR, name),
        outformat="png",
        show=False,
        direction=direction,
        graph_attr={"fontname": FONT, "fontsize": "20", "pad": "0.5", "nodesep": "0.8", "ranksep": "1.2"},
        node_attr={"fontname": FONT, "fontsize": "13"},
        edge_attr={"fontname": FONT, "fontsize": "12"},
    )


def box(label, color):
    return Cluster(label, graph_attr={"fontname": FONT, "fontsize": "14", "bgcolor": color})


# ① 전체 구성: 큰 블록만 -------------------------------------------------------------
with diagram("01-overview", "① 전체 구성 — 누가 무엇을 하나"):
    users = Users("유저")
    console = React("콘솔\n(예정)")
    with box("API: 원하는 상태를 기록", "#EAF6F1"):
        api = FastAPI("FastAPI")
    db = PostgreSQL("PostgreSQL\n유저 · 과금")
    with box("쿠버네티스 (k3s)", "#EEF2FB"):
        apiserver = APIServer("kube-apiserver\nCR = 원하는 상태")
        with box("operator: 클러스터를 맞춤", "#FDF3E7"):
            operator = Python("operator\n(kopf)")
        with box("유저 네임스페이스", "#F4F4F4"):
            nb = Custom("JupyterLab", JUPYTER)

    users >> console >> Edge(label="REST") >> api
    api >> Edge(label="가입·로그인 정보") >> db
    api >> Edge(label="CR 쓰기") >> apiserver
    apiserver >> Edge(label="Watch", color=ORANGE) >> operator
    operator >> Edge(label="리소스 생성", color=ORANGE) >> nb
    operator >> Edge(label="과금 구간 (예정)", **PLANNED) >> db
    users >> Edge(label="노트북 접속 (예정)", **PLANNED) >> nb


# ② 선언형 제어: 요청 하나의 순서 ---------------------------------------------------------
with diagram("02-declarative-flow", "② 선언형 제어 — workspace 생성 요청이 흘러가는 순서"):
    user = User("유저")
    api = FastAPI("API\nCR만 쓰고 바로 응답")
    with box("kube-apiserver: Workspace CR", "#EEF2FB"):
        spec = CRD("spec\n원하는 상태 (API가 씀)")
        status = CRD("status\n관찰 결과 (operator만 씀)")
    operator = Python("operator")
    with box("유저 네임스페이스", "#F4F4F4"):
        deploy = Deploy("PVC · Deployment\n· Service")
        pod = Custom("JupyterLab Pod", JUPYTER)

    user >> Edge(label="1. POST /workspaces\n→ 3. 바로 pending 응답") >> api
    api >> Edge(label="2. spec 기록") >> spec
    api >> Edge(label="8. GET: status 읽기", style="dotted") >> status
    spec >> Edge(label="4. Watch\n+ 60초마다 재확인", color=ORANGE) >> operator
    operator >> Edge(label="5. server-side apply (멱등)", color=ORANGE) >> deploy
    deploy >> pod
    pod >> Edge(xlabel="6. Ready 관찰", color=ORANGE, style="dashed", constraint="false") >> operator
    operator >> Edge(xlabel="7. phase = Running", color=ORANGE, constraint="false") >> status


# ③ 테넌트 격리 ---------------------------------------------------------------------
with diagram("03-tenant-isolation", "③ 테넌트 격리 — 가입하면 유저 전용 공간이 생긴다"):
    api = FastAPI("API\n(가입)")
    tenant = CRD("Tenant CR\n이름 = 유저 ID")
    operator = Python("operator")
    traefik = Traefik("Traefik")
    with box("namespace user-{B}", "#FFF0F0"):
        other = Pod("다른 유저 Pod")

    with box("namespace user-{A}", "#F4F4F4"):
        ns = NS("Namespace")
        quota = Quota("ResourceQuota\nCPU·메모리·개수 10")
        limits = LimitRange("LimitRange\n기본 requests/limits")
        netpol = NetworkPolicy("NetworkPolicy\nTraefik·operator만 들어옴")
        rb = RoleBinding("RoleBinding\nAPI: Secret get만")
        pod = Custom("A의 JupyterLab", JUPYTER)

    api >> Edge(label="1. 가입 때 생성") >> tenant
    tenant >> Edge(label="2. Watch", color=ORANGE) >> operator
    operator >> Edge(label="3. 멱등 생성 → 모두 되면 Ready", color=ORANGE) >> ns
    ns - Edge(style="invis") - quota - Edge(style="invis") - limits
    ns - Edge(style="invis") - netpol - Edge(style="invis") - rb
    traefik >> Edge(label="허용", color="darkgreen") >> pod
    operator >> Edge(label="허용", color="darkgreen") >> pod
    other >> Edge(label="차단", **BLOCKED) >> pod


# ④ workspace 리소스와 접속 -----------------------------------------------------------
with diagram("04-workspace-resources", "④ workspace — 하위 리소스와 접속 경로 (점선은 예정)"):
    user = User("유저 브라우저")
    traefik = Traefik("Traefik")
    cr = CRD("Workspace CR\ntype · size\ndesiredState")
    operator = Python("operator\nfinalizer")

    with box("namespace user-{id} — 모두 ownerReferences로 CR에 묶임", "#F4F4F4"):
        ing = Ing("Ingress\nworkspace별 URL")
        svc = SVC("Service")
        deploy = Deploy("Deployment\nRunning=1 / Stopped=0")
        pvc = PVC("PVC\n작업 파일 (중지해도 유지)")
        secret = Secret("Secret\n노트북 토큰")
        nb = Custom("JupyterLab Pod\nnon-root · readinessProbe", JUPYTER)

    cr >> Edge(label="Watch", color=ORANGE) >> operator
    operator >> Edge(label="server-side apply", color=ORANGE) >> deploy
    operator >> Edge(color=ORANGE) >> svc
    operator >> Edge(color=ORANGE) >> pvc
    operator >> Edge(**PLANNED) >> ing
    operator >> Edge(**PLANNED) >> secret
    deploy >> nb
    pvc - nb
    secret >> Edge(**PLANNED) >> nb
    user >> Edge(label="URL + 토큰", **PLANNED) >> traefik >> Edge(**PLANNED) >> ing >> Edge(**PLANNED) >> svc >> nb


# ⑤ 과금 (예정) ---------------------------------------------------------------------
with diagram("05-billing", "⑤ 과금 (예정) — 실제로 쓸 수 있었던 시간만 초 단위로"):
    user = User("유저")
    nb = Custom("JupyterLab Pod", JUPYTER)
    operator = Python("operator")
    with box("PostgreSQL", "#EEF2FB"):
        seg = PostgreSQL("usage_segments\n구간: 시작~끝, 단가 스냅샷\n열린 구간은 workspace당 1개")
        daily = PostgreSQL("daily_usage\n(유저, workspace, 날짜)\nNUMERIC 금액")
    job = Python("일 집계 (구동 방식은 PRD에서)\nUTC 날짜로 자름 · 멱등 upsert")
    api = FastAPI("사용량 API")

    nb >> Edge(label="Ready 관찰", color=ORANGE) >> operator
    operator >> Edge(label="Ready → 구간 열기\n중지·삭제·실패·유휴 → 닫기", color=ORANGE) >> seg
    seg >> Edge(label="닫힌 구간") >> job >> Edge(label="upsert") >> daily
    daily >> Edge(label="일별 시간·금액") >> api >> user

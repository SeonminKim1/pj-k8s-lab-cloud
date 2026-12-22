"""아키텍처 전체 그림(docs/architecture/architecture.png)을 가로형으로 그린다(Graphviz DOT, 아이콘은 diagrams 패키지).

준비: graphviz(`brew install graphviz`), `pip install diagrams`(아이콘만 씀), Jupyter 로고 PNG 한 장.
실행: python docs/architecture.py docs/architecture/architecture <jupyter-logo.png>

왼쪽에서 오른쪽으로: 유저 → ① 요청 → ② 원하는 상태(CR) → ③ 맞추기(operator) → ④ 유저 네임스페이스.
위쪽은 제어 흐름, 아래쪽 줄(Traefik → Ingress)은 브라우저의 노트북 접속 경로다.
색: 주황 = operator가 맞추는 흐름, 회색 = 요청·조회, 파랑 점선 = 노트북 접속.
"""
import os
import subprocess
import sys

import diagrams

OUT = sys.argv[1]
JUPYTER = os.path.abspath(sys.argv[2])
RES = os.path.join(os.path.dirname(os.path.dirname(diagrams.__file__)), "resources")
FONT = "Apple SD Gothic Neo"
BOLD = "Apple SD Gothic Neo Bold"  # 제목 · 상자 이름 · 핵심 흐름
ORANGE, GRAY, BLUE = "#E8710A", "#5F6B7A", "#2F6FD6"


def node(name, label, path, size=56):
    image = JUPYTER if path == "jupyter" else os.path.join(RES, path)
    text = label.replace("\\n", "<BR/>")
    return (f'{name} [shape=plaintext, label=<<TABLE BORDER="0" CELLSPACING="2" CELLPADDING="0">'
            f'<TR><TD FIXEDSIZE="TRUE" WIDTH="{size}" HEIGHT="{size}"><IMG SRC="{image}" SCALE="TRUE"/></TD></TR>'
            f'<TR><TD>{text}</TD></TR></TABLE>>];')


def cluster(name, label, color, body):
    return (f'subgraph cluster_{name} {{ label="{label}"; style="rounded,filled"; fillcolor="{color}"; '
            f'color="#C9D1DB"; penwidth=1.5; margin=20; fontname="{BOLD}"; fontsize=16; labeljust=l;\n' + "\n".join(body) + "\n}")


def orange(extra=""):
    return f'color="{ORANGE}", fontcolor="{ORANGE}", fontname="{BOLD}", fontsize=13, penwidth=2.2{extra}'


def blue(extra=""):
    return f'color="{BLUE}", fontcolor="{BLUE}", fontname="{BOLD}", fontsize=13, style=dashed, penwidth=1.7{extra}'


lines = [
    "digraph G {",
    f'graph [rankdir=LR, fontname="{BOLD}", fontsize=24, labelloc=t, pad=0.3, nodesep=0.3, ranksep=0.6, '
    f'newrank=true, compound=true, splines=spline, label="k8s-lab-cloud — 멀티테넌트 JupyterLab 실습 플랫폼\\n "];',
    f'node [fontname="{FONT}", fontsize=12];',
    f'edge [fontname="{FONT}", fontsize=12, color="{GRAY}", fontcolor="{GRAY}", penwidth=1.5, arrowsize=0.8];',
    node("users", "유저\\n(브라우저)", "onprem/client/users.png", 64),
    cluster("k3s", "k3s 클러스터   (엘리스 클라우드 VM · 로컬 k3d)", "#F7F9FC", [
        cluster("req", "① 요청", "#FFFFFF", [
            node("console", "콘솔\\nReact + TypeScript", "programming/framework/react.png"),
            node("api", "API (FastAPI)\\nJWT 인증 · 입력 검증\\nCR만 쓰고 바로 응답", "programming/framework/fastapi.png"),
        ]),
        cluster("cr", "② 원하는 상태 (CR)", "#EEF2FB", [
            node("apiserver", "kube-apiserver", "k8s/controlplane/api.png"),
            node("crd", "Tenant · Workspace\\nspec / status", "k8s/others/crd.png"),
        ]),
        node("db", "PostgreSQL\\n유저 · 사용 구간 · 일 집계", "onprem/database/postgresql.png"),
        cluster("op", "③ 맞추기", "#FDF3E7", [
            node("operator", "operator (kopf)\\n별도 프로세스 1개\\nWatch + 60초 재확인", "programming/language/python.png"),
        ]),
        node("traefik", "Traefik\\nIngress 컨트롤러", "onprem/network/traefik.png"),
        cluster("ns", "④ 유저 네임스페이스   user-{유저 ID}", "#FFFFFF", [
            cluster("tn", "Tenant: 격리 (가입 시)", "#F2F4F7", [
                node("quota", "ResourceQuota ×2\\n실행 한도 · 개수 10", "k8s/clusterconfig/quota.png"),
                node("limits", "LimitRange", "k8s/clusterconfig/limits.png"),
                node("netpol", "NetworkPolicy\\nTraefik · operator만", "k8s/network/netpol.png"),
                node("rb", "RoleBinding\\nAPI: Secret get", "k8s/rbac/rb.png"),
            ]),
            cluster("ws", "Workspace: 실습 환경 (ownerReferences)", "#F2F4F7", [
                node("ing", "Ingress\\nworkspace별 URL", "k8s/network/ing.png"),
                node("svc", "Service", "k8s/network/svc.png"),
                node("pod", "JupyterLab Pod\\nreplicas 1 / 0", "jupyter"),
                node("pvc", "PVC\\n작업 파일", "k8s/storage/pvc.png"),
                node("secret", "Secret\\n노트북 토큰", "k8s/podconfig/secret.png"),
            ]),
        ]),
    ]),
    # 열(rank) 고정: 유저 | 콘솔·API·Traefik | apiserver·CRD·DB | operator | 네임스페이스 2열
    "{rank=same; console; api; traefik;}",
    "{rank=same; apiserver; crd; db;}",
    "{rank=same; quota; netpol; ing; svc; secret;}",
    "{rank=same; limits; rb; pod; pvc;}",
    # 위아래 순서와 열 순서를 잡는 보이지 않는 선
    "apiserver -> crd -> db [style=invis];",
    "operator -> quota [style=invis];",
    "quota -> netpol [style=invis]; limits -> rb [style=invis];",
    "quota -> limits [style=invis]; netpol -> rb [style=invis];",
    # 요청
    "users -> console;",
    'console -> api [xlabel="REST  "];',
    'api -> apiserver [label="CR 생성 · 변경 · 삭제"];',
    'api -> db [label="유저 · 사용량 조회"];',
    # operator가 맞추는 흐름
    f'apiserver -> operator [label="Watch", {orange()}];',
    f'operator -> quota [label="Tenant 반영", {orange(", lhead=cluster_tn")}];',
    f'operator -> ing [label="Workspace 반영", {orange(", lhead=cluster_ws")}];',
    f'operator -> db [label="사용 구간 · 일 집계", {orange(", constraint=false")}];',
    # 하위 리소스
    "svc -> ing [dir=back];",
    "svc -> pod;",
    "secret -> pod [label=\"참조\"];",
    "pvc -> pod [dir=none];",
    # 노트북 접속 (아래쪽 줄)
    f'users -> traefik [label="노트북 접속 (URL + 토큰)", {blue()}];',
    f'traefik -> ing [{blue()}];',
    "}",
]

with open(OUT + ".dot", "w") as f:
    f.write("\n".join(lines))
subprocess.run(["dot", "-Tpng", "-Gdpi=110", OUT + ".dot", "-o", OUT + ".png"], check=True)
os.remove(OUT + ".dot")

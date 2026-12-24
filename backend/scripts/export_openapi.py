"""OpenAPI 스냅샷(`backend/openapi.json`)을 다시 만든다. `backend/`에서 `uv run python -m scripts.export_openapi`.

앱을 import만 한다. lifespan(DB·클러스터·JWT 키)을 돌리지 않으므로 환경 변수 없이 돈다.
"""

from pathlib import Path

from src.core.openapi import render_openapi
from src.main import app

SNAPSHOT = Path(__file__).resolve().parents[1] / "openapi.json"


def main() -> None:
    SNAPSHOT.write_text(render_openapi(app), encoding="utf-8")
    print(f"{SNAPSHOT} 갱신")


if __name__ == "__main__":
    main()

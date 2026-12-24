from pathlib import Path

from src.core.openapi import render_openapi
from src.main import app

SNAPSHOT = Path(__file__).resolve().parents[1] / "openapi.json"


# 커밋한 계약(backend/openapi.json)이 코드에서 만든 문서와 글자 단위로 같다
# (docs/031-api-openapi-snapshot/spec.md "스냅샷 테스트").
def test_snapshot_matches_code() -> None:
    assert SNAPSHOT.exists(), (
        f"{SNAPSHOT}가 없다. backend/에서 `uv run python -m scripts.export_openapi`"
    )
    assert SNAPSHOT.read_text(encoding="utf-8") == render_openapi(app), (
        "OpenAPI가 바뀌었다. backend/에서 `uv run python -m scripts.export_openapi`로 다시 만들고, "
        "console/에서 `npm test`로 콘솔 대조 테스트도 돌릴 것"
    )

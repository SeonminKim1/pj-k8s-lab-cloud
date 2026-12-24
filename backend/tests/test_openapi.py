from fastapi import FastAPI
from pydantic import BaseModel

from src.core.openapi import build_openapi, render_openapi


class _Body(BaseModel):
    name: str


def _app() -> FastAPI:
    """body·쿼리 검증이 있어 FastAPI가 422 문서를 만드는 작은 앱."""
    app = FastAPI()

    @app.post("/items")
    async def create(body: _Body) -> dict[str, str]:
        return {"name": body.name}

    @app.get("/items")
    async def list_items(limit: int = 10) -> dict[str, int]:
        return {"limit": limit}

    app.openapi = lambda: build_openapi(app)  # type: ignore[method-assign]
    return app


# 모든 operation에서 422가 사라지고, 검증 에러 스키마도 없다. 다른 응답과 요청 스키마는 남는다.
def test_removes_422() -> None:
    schema = _app().openapi()
    for operation in schema["paths"]["/items"].values():
        assert "422" not in operation["responses"]
        assert "200" in operation["responses"]
    schemas = schema["components"]["schemas"]
    assert "HTTPValidationError" not in schemas
    assert "ValidationError" not in schemas
    assert "_Body" in schemas


# 한 번 만든 스키마는 캐시해 같은 객체를 돌려준다.
def test_cached() -> None:
    app = _app()
    assert app.openapi() is app.openapi()


# 스냅샷 형식(docs/031-api-openapi-snapshot/spec.md "스냅샷 파일"): 들여쓰기 2칸, 한글 그대로, 끝 줄바꿈 하나,
# 키 순서는 FastAPI가 만든 그대로.
def test_render_format() -> None:
    app = FastAPI(title="실습")

    @app.get("/b")
    async def b() -> dict[str, str]:
        return {}

    @app.get("/a")
    async def a() -> dict[str, str]:
        return {}

    app.openapi = lambda: build_openapi(app)  # type: ignore[method-assign]
    text = render_openapi(app)
    assert text.startswith('{\n  "openapi": ')
    assert '"title": "실습"' in text
    assert text.endswith("}\n")
    assert not text.endswith("\n\n")
    assert text.index('"/b"') < text.index('"/a"')

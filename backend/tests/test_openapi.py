from fastapi import FastAPI
from pydantic import BaseModel

from src.core.openapi import build_openapi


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

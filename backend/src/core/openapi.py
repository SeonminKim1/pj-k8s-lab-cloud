"""OpenAPI 문서 후처리. 422는 400으로 바꿔 응답하므로 문서에서도 없앤다(`CLAUDE.md` "에러 상태 코드")."""

from typing import Any

from fastapi import FastAPI

# FastAPI가 422 응답 문서에 쓰는 스키마.
_VALIDATION_SCHEMAS = ("HTTPValidationError", "ValidationError")


def build_openapi(app: FastAPI) -> dict[str, Any]:
    """기본 OpenAPI 스키마에서 모든 operation의 422와 검증 에러 스키마를 지운다.

    `app.openapi = lambda: build_openapi(app)`로 연결한다. 결과는 `app.openapi_schema`에 캐시된다.
    """
    if app.openapi_schema:
        return app.openapi_schema
    # 기본 구현이 앱 설정(title, version 등)대로 만들고 app.openapi_schema에 캐시한다.
    schema = FastAPI.openapi(app)
    for path_item in schema.get("paths", {}).values():
        for operation in path_item.values():
            if isinstance(operation, dict):
                operation.get("responses", {}).pop("422", None)
    component_schemas = schema.get("components", {}).get("schemas", {})
    for name in _VALIDATION_SCHEMAS:
        component_schemas.pop(name, None)
    return schema

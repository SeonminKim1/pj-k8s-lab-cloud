# API·operator·마이그레이션이 함께 쓰는 이미지. 실행 명령만 다르다(deploy/app/base).
# 운영 빌드·배포: deploy/prod.sh release (로컬 확인은 deploy/install.sh local)
FROM python:3.11-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /usr/local/bin/uv
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
# 의존성만 먼저 설치해 코드 변경 때 이 층을 다시 쓰게 한다. 개발 의존성은 넣지 않는다.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.11-slim
WORKDIR /app
COPY --from=build /app/.venv /app/.venv
COPY alembic.ini ./
COPY migrations ./migrations
COPY src ./src
# 숫자 UID로 둬야 쿠버네티스 runAsNonRoot가 이미지만 보고 확인할 수 있다.
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin app
USER 10001
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
# Traefik이 보낸 X-Forwarded-Proto·For를 믿어 리다이렉트가 https로 나가고 클라이언트 IP로 시도를 센다.
# 믿을 프록시는 환경 변수 FORWARDED_ALLOW_IPS(uvicorn이 읽는다)로 배포가 정한다. "*"로 두면 누가 보낸
# X-Forwarded-For든 맨 왼쪽 값을 믿어 IP 시도 제한을 피할 수 있다(docs/045-api-auth-trial-and-rate-limit/spec.md).
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]

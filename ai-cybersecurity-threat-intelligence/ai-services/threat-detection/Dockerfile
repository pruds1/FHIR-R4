FROM python:3.12-slim AS build
WORKDIR /src
COPY ai-services/threat-detection/pyproject.toml .
RUN pip install --no-cache-dir --prefix=/install .

FROM python:3.12-slim
RUN useradd --system --uid 10001 --no-create-home app \
 && apt-get update && apt-get install -y --no-install-recommends curl libgomp1 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /install /usr/local
WORKDIR /srv/ai-services/threat-detection
COPY ai-services/threat-detection/app ./app
COPY datasets /srv/datasets
RUN mkdir -p models && chown app:app models
USER 10001
ENV MODEL_DIR=/srv/ai-services/threat-detection/models PORT=9001
EXPOSE 9001
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD curl -fsS http://127.0.0.1:9001/health/live || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "9001"]

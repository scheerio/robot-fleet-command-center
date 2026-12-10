# The robot simulator. Build from the repo root: docker build -f sim/Dockerfile .
# Dependencies come from sim/requirements.txt (exported from uv.lock with hashes), so the image
# gets exactly the locked versions without needing uv itself.
FROM python:3.14.10-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/sim/src
WORKDIR /app
COPY sim/requirements.txt sim/requirements.txt
RUN pip install --no-cache-dir --require-hashes -r sim/requirements.txt
COPY sim/src sim/src
# The simulator finds the site map and robot models at ../../../contracts from its source.
COPY contracts/site-atx1.json contracts/robot-models.json contracts/
USER 65534:65534
ENTRYPOINT ["python", "-m", "rfcc_sim"]

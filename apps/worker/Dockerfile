FROM docker.io/library/python:3.13-alpine@sha256:b47659d21a60135f52f162f9a9234784dcef99bdbaf6cd57c8486bfd0eddb29d
WORKDIR /code
COPY apps/worker/providers.txt .
RUN pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --require-hashes -r providers.txt
COPY apps/worker/providers.py apps/worker/enrich.py ./
COPY services/wake-relay/wake-relay.py ./
USER 101
CMD ["python", "-Bu", "/code/enrich.py"]

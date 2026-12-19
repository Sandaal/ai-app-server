# MinIO and its client mc, built from source: MinIO no longer publishes
# free images or binaries. Pinned to the releases the connector tests and
# the live-knowledge example were written against.
#
#   docker compose builds it from this file (sample/compose.yaml).
FROM golang:1.24-bookworm AS build
ARG MINIO_RELEASE=RELEASE.2025-01-20T14-49-07Z
ARG MC_RELEASE=RELEASE.2025-01-17T23-25-50Z
RUN git clone --depth 1 --branch ${MINIO_RELEASE} https://github.com/minio/minio /minio-src \
 && cd /minio-src && CGO_ENABLED=0 go build -trimpath -o /usr/bin/minio .
RUN git clone --depth 1 --branch ${MC_RELEASE} https://github.com/minio/mc /mc-src \
 && cd /mc-src && CGO_ENABLED=0 go build -trimpath -o /usr/bin/mc .

FROM debian:bookworm-slim
COPY --from=build /usr/bin/minio /usr/bin/mc /usr/bin/
EXPOSE 9000 9001
ENTRYPOINT ["minio"]

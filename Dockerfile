# syntax=docker/dockerfile:1.7

# ==============================================================================
# Stage 1: Build Frontend + Node.js 22 Single Executable Application (SEA)
# ==============================================================================
FROM node:22-bookworm-slim AS builder

WORKDIR /build

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund

COPY . .

RUN npm run build:binary && \
    cp "$(command -v node)" /tmp/sshdesktop-server && \
    npx --yes postject@1.0.0-alpha.6 \
      /tmp/sshdesktop-server \
      NODE_SEA_BLOB \
      dist-server/sea-prep.blob \
      --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2 && \
    chmod 0755 /tmp/sshdesktop-server && \
    /tmp/sshdesktop-server --version && \
    /tmp/sshdesktop-server --help >/dev/null

# ==============================================================================
# Stage 2: Minimal Hardened Debian Runtime (Non-Root, Zero Build Toolchain)
# ==============================================================================
FROM debian:bookworm-slim AS runtime

ARG VERSION="1.0.0"
ARG VCS_REF="dev"
ARG BUILD_DATE=""

LABEL org.opencontainers.image.title="SSH Desktop" \
      org.opencontainers.image.description="Agentless Remote Linux Desktop & Enterprise SSH Workspace (Web Mode)" \
      org.opencontainers.image.url="https://sshdesktop.com" \
      org.opencontainers.image.documentation="https://sshdesktop.com" \
      org.opencontainers.image.source="https://github.com/sshdesktop/sshdesktop" \
      org.opencontainers.image.vendor="SSH Desktop Contributors" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.licenses="Apache-2.0"

RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates tini && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/* && \
    groupadd --gid 10001 --system sshdesktop && \
    useradd --uid 10001 --gid 10001 --system --home-dir /var/lib/sshdesktop --shell /usr/sbin/nologin sshdesktop && \
    install -d -m 0700 -o sshdesktop -g sshdesktop /var/lib/sshdesktop

COPY --from=builder /tmp/sshdesktop-server /usr/bin/sshdesktop-server

ENV HOST="0.0.0.0" \
    FRONTEND_PORT="2222" \
    BACKEND_HOST="127.0.0.1" \
    BACKEND_PORT="2020" \
    SSHDESKTOP_DATA_DIR="/var/lib/sshdesktop" \
    NODE_ENV="production"

WORKDIR /var/lib/sshdesktop
USER 10001:10001

EXPOSE 2222
VOLUME ["/var/lib/sshdesktop"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/usr/bin/sshdesktop-server", "--healthcheck"]

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/bin/sshdesktop-server"]
CMD ["--host", "0.0.0.0", "--backend-host", "127.0.0.1", "--port", "2222", "--backend-port", "2020", "--data-dir", "/var/lib/sshdesktop"]

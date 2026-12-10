# Hive runtime image: Claude Code CLI + the hive scheduler and chat bridge.
# The repository is bind-mounted at /workspace so agents work on your real checkout.
# The full bookworm image already has git, curl, bash and CA certificates: no apt step.
FROM node:22-bookworm

# Optional extra CA (build secret "extra_ca") for networks whose proxy inspects TLS.
ARG CLAUDE_CODE_VERSION=latest
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" && npm cache clean --force

# Linux-native dependencies live in the image; a named volume overlays them onto the mount.
WORKDIR /workspace/hive
COPY hive/package.json hive/package-lock.json ./
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    npm ci --no-audit --no-fund && chown -R node:node /workspace

COPY hive/deploy/entrypoint.sh /usr/local/bin/hive-entrypoint
RUN chmod +x /usr/local/bin/hive-entrypoint

# Any uid (the checkout owner's, via compose "user:") can use this home.
RUN chmod 1777 /home/node
USER node
ENV CLAUDE_PROJECT_DIR=/workspace NODE_ENV=production
WORKDIR /workspace
# PID 1 signal handling comes from `init: true` in docker-compose.yml (or docker run --init).
ENTRYPOINT ["hive-entrypoint"]
CMD ["node", "--no-warnings", "hive/src/scheduler.mjs"]

# Hive runtime image: Claude Code CLI + the hive scheduler and chat bridge.
# The repository is bind-mounted at /workspace so agents work on your real checkout.
# The full bookworm image already has git, curl, bash and CA certificates: no apt step.
FROM node:22-bookworm

ARG CLAUDE_CODE_VERSION=latest
RUN npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" && npm cache clean --force

# Linux-native dependencies live in the image; a named volume overlays them onto the mount.
WORKDIR /workspace/hive
COPY hive/package.json hive/package-lock.json ./
RUN npm ci --no-audit --no-fund && chown -R node:node /workspace

COPY hive/deploy/entrypoint.sh /usr/local/bin/hive-entrypoint
RUN chmod +x /usr/local/bin/hive-entrypoint

USER node
ENV CLAUDE_PROJECT_DIR=/workspace NODE_ENV=production
WORKDIR /workspace
# PID 1 signal handling comes from `init: true` in docker-compose.yml (or docker run --init).
ENTRYPOINT ["hive-entrypoint"]
CMD ["node", "--no-warnings", "hive/src/scheduler.mjs"]

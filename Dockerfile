# 时段待办服务：多端同步（浏览器 / PWA / 各端 App）+ 远程 MCP。零 npm 依赖，只用 Node 内置模块。
# 国内拉不到 Docker Hub 时可换镜像站：docker build --build-arg NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine .
ARG NODE_IMAGE=node:22-alpine
FROM ${NODE_IMAGE}

ENV NODE_ENV=production \
    TODO_GANTT_DATA_DIR=/data \
    PORT=8080 \
    HOST=0.0.0.0 \
    TZ=Asia/Shanghai

# 「今天」「已过时」、报表的日期都按 TZ 算
RUN apk add --no-cache tzdata \
 && mkdir -p /data && chown node:node /data

WORKDIR /app
COPY --chown=node:node package.json index.html manifest.webmanifest sw.js ./
COPY --chown=node:node icons ./icons
COPY --chown=node:node bin ./bin
COPY --chown=node:node src ./src
COPY --chown=node:node server ./server

USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1
CMD ["node", "bin/todo-gantt.js", "serve"]

FROM node:24-bookworm-slim AS build
WORKDIR /workspace
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY . .
RUN corepack yarn install --immutable && corepack yarn turbo run build --filter=@hollyplay/api
FROM build AS migrate
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace/packages/database
RUN node ../../node_modules/prisma/build/index.js version
CMD ["node", "../../node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM build AS runtime-deps
RUN corepack yarn workspaces focus @hollyplay/api --production

FROM node:24-bookworm-slim
WORKDIR /workspace
COPY --from=runtime-deps /workspace/node_modules ./node_modules
COPY --from=runtime-deps /workspace/packages/contracts/package.json ./packages/contracts/
COPY --from=runtime-deps /workspace/packages/contracts/dist ./packages/contracts/dist
COPY --from=runtime-deps /workspace/packages/database/package.json ./packages/database/
COPY --from=runtime-deps /workspace/packages/database/dist ./packages/database/dist
COPY --from=runtime-deps /workspace/apps/api/package.json ./apps/api/
COPY --from=runtime-deps /workspace/apps/api/dist ./apps/api/dist
USER node
CMD ["node", "apps/api/dist/server.js"]

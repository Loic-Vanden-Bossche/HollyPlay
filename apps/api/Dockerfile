FROM node:24-bookworm-slim AS build
WORKDIR /workspace
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY . .
RUN corepack yarn install --immutable && corepack yarn turbo run build --filter=@hollyplay/api
RUN corepack yarn workspaces focus @hollyplay/api --production

FROM node:24-bookworm-slim
WORKDIR /workspace
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/packages/contracts/package.json ./packages/contracts/
COPY --from=build /workspace/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /workspace/packages/database/package.json ./packages/database/
COPY --from=build /workspace/packages/database/dist ./packages/database/dist
COPY --from=build /workspace/apps/api/package.json ./apps/api/
COPY --from=build /workspace/apps/api/dist ./apps/api/dist
USER node
CMD ["node", "apps/api/dist/server.js"]

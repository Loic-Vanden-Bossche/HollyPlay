FROM docker.io/mrcreativ3001/moonlight-web-stream@sha256:dc28764df05bae8c365f694a36b5b02806859eac0cac0869b6b3e8d760e41349 AS moonlight
FROM node:24-bookworm-slim AS build
WORKDIR /workspace
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY . .
RUN corepack yarn install --immutable && corepack yarn turbo run build --filter=@hollyplay/web
COPY --from=moonlight /moonlight-web/static/stream.js /upstream.js
RUN node apps/web/moonlight/compile.mjs /upstream.js apps/web/dist/stream.js
FROM caddy:2-alpine AS selfhost
COPY --from=build /workspace/apps/web/dist /srv/portal
RUN cd /srv/portal && \
    sed -i 's/<body .*>/<body data-direct="true" data-session="false" data-wake="false">/' hollygaming.html && \
    sed -i '/%{ if dualsense_enabled/,/%{ endif/d; s/<body /<body data-direct="true" /' stream.html && \
    rm -f admin-pair.* dualsense.* gateway-entry.html

FROM docker.io/nginxinc/nginx-unprivileged@sha256:7377697a821c131a924a7105fafbe7414db4e9fcc77a6f08f776f33f141ec3f8
COPY --from=build /workspace/apps/web/dist /srv/hollygaming

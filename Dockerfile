# Build stage: install production dependencies from the lock file.
# On a release pin the lock file uses registry versions. On the working branch it may use
# file: links to sibling folders; those folders are copied into the build context next to
# runtime, and each linked package is installed so Node can resolve its own imports map.
# Base image pinned by exact Node 26 patch and digest read from the registry.
FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS build
WORKDIR /srv
COPY . /srv/
RUN set -eu; \
  if [ -f /srv/contracts/package.json ]; then npm --prefix /srv/contracts ci --omit=dev --ignore-scripts; fi; \
  if [ -f /srv/plugin-sdk/package.json ]; then npm --prefix /srv/plugin-sdk ci --omit=dev --ignore-scripts; fi; \
  npm --prefix /srv/runtime ci --omit=dev --ignore-scripts; \
  npm cache clean --force
WORKDIR /srv/runtime

FROM node:26.13.0-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072
ENV NODE_ENV=production
COPY --from=build /srv /srv
RUN mkdir -p /data && chown node:node /data && chmod 0700 /data && rm -f /srv/Dockerfile /srv/.dockerignore
WORKDIR /srv/runtime
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["node", "src/ops/healthcheck.mjs"]
ENTRYPOINT ["node", "src/container.mjs"]
CMD ["serve"]

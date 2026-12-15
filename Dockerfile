FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi && \
    npm ci --no-audit --no-fund --strict-ssl=true

FROM dependencies AS build
COPY tsconfig*.json ./
COPY src/ src/
RUN npm run build && npm prune --offline --omit=dev --no-audit --no-fund

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node --from=build /app/node_modules node_modules/
COPY --chown=node:node --from=build /app/dist dist/
COPY --chown=node:node db/ db/
COPY --chown=node:node package.json ./
USER node
CMD ["node", "dist/main.js"]

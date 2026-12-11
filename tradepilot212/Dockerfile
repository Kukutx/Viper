FROM node:26-alpine AS build
WORKDIR /app
# Node 25 and later no longer ship Corepack; it installs the pnpm that package.json's packageManager names.
RUN npm install --global corepack@0.37 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:26-alpine AS runtime
WORKDIR /app
RUN npm install --global corepack@0.37 && corepack enable
ENV NODE_ENV=production
ENV PORT=8000
# A published port reaches the container's own interface, not its loopback; outside Docker the server listens on
# loopback while PUBLIC_BASE_URL is a localhost address.
ENV TRADEPILOT_HOST=0.0.0.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=build /app/dist ./dist
# The server runs as the image's unprivileged node user; only the state folder is writable by it.
RUN mkdir -p /app/.data && chown node:node /app/.data && chmod 700 /app/.data
USER node
EXPOSE 8000
CMD ["node", "dist/node/adapters/node/index.js"]

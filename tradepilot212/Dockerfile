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
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=build /app/dist ./dist
EXPOSE 8000
CMD ["node", "dist/node/adapters/node/index.js"]

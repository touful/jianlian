# API 镜像：多阶段构建
# build 阶段：全量依赖仅用于 prisma generate（产物落在本包 src/generated/，随源码走）；
# 运行阶段：--prod 重装依赖，剔除 vitest/typescript/@types 等开发链。
# 生产以 tsx 直跑 TS；迁移和 seed 由维护者显式执行，prisma 与 tsx 保留在运行时依赖中。
FROM node:24.22.1-alpine AS build
RUN corepack enable

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY patches/ patches/
RUN pnpm install --frozen-lockfile

COPY packages/shared/src packages/shared/src
COPY packages/shared/tsconfig.json packages/shared/
COPY apps/api/src apps/api/src
COPY apps/api/prisma apps/api/prisma
COPY apps/api/tsconfig.json apps/api/

WORKDIR /app/apps/api
RUN pnpm prisma generate

FROM node:24.22.1-alpine
RUN corepack enable

WORKDIR /app

# 清单层与 build 阶段一致，共享缓存；--prod 只装 dependencies
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY patches/ patches/
RUN pnpm install --frozen-lockfile --prod

COPY --chown=node:node packages/shared/src packages/shared/src
COPY --chown=node:node packages/shared/tsconfig.json packages/shared/
COPY --from=build --chown=node:node /app/apps/api/src apps/api/src
COPY --chown=node:node apps/api/prisma apps/api/prisma
COPY --chown=node:node apps/api/tsconfig.json apps/api/
COPY LICENSE /app/LICENSE
COPY apps/web/public/third-party-notices /app/third-party-notices

USER node
WORKDIR /app/apps/api

EXPOSE 3000

# 服务重启只启动进程，不修改数据库结构或系统动作目录。
CMD ["./node_modules/.bin/tsx", "src/index.ts"]

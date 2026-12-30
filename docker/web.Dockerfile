# Web 镜像：阶段一构建静态资源，阶段二 Nginx 托管 + /api 反代
FROM node:24.22.1-alpine AS build

RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY patches/ patches/
RUN pnpm install --frozen-lockfile

COPY packages/shared/src packages/shared/src
COPY packages/shared/tsconfig.json packages/shared/
COPY apps/web/src apps/web/src
COPY apps/web/public apps/web/public
COPY apps/web/index.html apps/web/vite.config.ts apps/web/tsconfig.json apps/web/

# VITE_API_BASE_URL 留空 = 同域相对路径 /api（经本镜像 Nginx 反代到 api 服务）
# 类型检查（tsc --noEmit）在开发机执行，镜像内直接产出静态资源
COPY apps/web/android-env.ts apps/web/
ARG VITE_SOURCE_URL
RUN pnpm --filter @jiansheng/web exec vite build

FROM nginx:1.30.6-alpine

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY LICENSE /usr/share/nginx/html/LICENSE.txt

EXPOSE 80

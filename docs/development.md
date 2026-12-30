# 开发与自托管

官方免费服务见 [简练首页](https://jiansheng.touful.cn)。以下流程会创建独立实例。自建数据库从空库开始，用户、令牌和训练记录均由实例维护者管理。请勿把公开版迁移直接应用到其他实例已有的数据库。

## 本地开发

需要 Node.js 24（至少 24.14.0）、pnpm 11.1.3 和 PostgreSQL 16。Windows 建议使用较短的纯英文工作路径，避免 Gradle 测试进程加载类时遇到路径编码问题。下文的 `cp` 可在 PowerShell 中用 `Copy-Item` 代替。

```sh
git clone https://github.com/touful/jianlian.git
cd jianlian
corepack enable
pnpm install --frozen-lockfile
cp apps/api/.env.example apps/api/.env
```

准备一个空的本地数据库。在 `apps/api/.env` 中设置 `DATABASE_URL`，确认主机为回环地址，端口、角色、密码和库名与本机一致。为 `JWT_ACCESS_SECRET` 生成独立随机值，例如 `openssl rand -hex 32`。保持 `WEB_ORIGIN=http://localhost:5173`。不要把真实配置、签名文件和备份放进 Git。

```sh
pnpm --filter @jiansheng/api db:generate
pnpm --filter @jiansheng/api db:deploy
pnpm db:seed
pnpm dev
```

打开 `http://localhost:5173`，注册本地测试账号。Vite 把 `/api` 和 `/mcp` 转发到 `127.0.0.1:3000`。开发环境请限制在可信主机上，勿将开发端口直接暴露到公网。Web 默认使用同源请求。API 使用 `tsx` 运行，启动时不会自动迁移或初始化数据。

`db:deploy` 应用已有迁移，`db:seed` 补齐 317 个系统动作。公开版的最后一份目录迁移 `20261028000001_system_catalog` 和初始化脚本只补缺失的系统定义，保留同名私人动作及其关联。`db:migrate` 用于开发新迁移，初始化现有结构请用 `db:deploy`。

## 用 Docker Compose 部署

需要带 Compose v2 的 Docker 环境、一台能提供 HTTPS 的反向代理和自己的域名。先在根目录执行 `cp .env.example .env`。这里的 `.env` 只用于 Compose，和本地开发的 `apps/api/.env` 分开。

- `POSTGRES_PASSWORD` 和 `JWT_ACCESS_SECRET` 分别用 `openssl rand -hex 32` 生成。数据库连接由 Compose 拼接，建议使用十六进制密码，用户名和库名使用字母、数字和下划线。请在安全位置保管密钥，修改数据库容器的环境变量不会替已有数据卷改密码。
- `WEB_ORIGIN` 填写准确的站点来源，例如 `https://fitness.example.org`。不要加路径或末尾斜杠。配套 Android WebView 需要额外允许 `http://localhost`，用英文逗号分隔。
- `TRUSTED_PROXY_CIDRS` 只填写受控代理的地址或专用网段。未配置时 API 不信任转发头，多名用户可能共享限流额度。外层代理应覆盖来自公网的伪造转发头并保留原始 Host。
- 提供修改版服务时，把 `VITE_SOURCE_URL` 指向用户能免费下载本实例对应源码的位置，重新构建 Web 和客户端。登录页和「我的」中均有源码入口。请保留第三方声明并遵循 [AGPL 第 13 条](../LICENSE)。

在仓库根目录运行。数据库就绪后再执行两个初始化命令：

```sh
docker compose config --quiet
docker compose build
docker compose up -d --wait postgres
docker compose run --rm api ./node_modules/.bin/prisma migrate deploy
docker compose run --rm api ./node_modules/.bin/tsx prisma/seed.ts
docker compose up -d api web
docker compose ps
```

默认只发布 `127.0.0.1:8080`。外层 HTTPS 代理将请求转给此地址，保留 Host，并允许 `/mcp` 使用流式 HTTP。生产模式使用安全 Cookie。用本机 `curl -fsS http://127.0.0.1:8080/api/ready` 检查 API 和数据库，再从自己的 HTTPS 站点验证注册、登录、离线记录及同步。`/api/health` 只检查进程。可选权限限制见 [compose.hardening.yml](../docker/compose.hardening.yml)，启用前请先在测试环境验证。

### 备份与升级

数据库使用 Compose 命名卷。升级前应备份并验证恢复，保留可回退的应用版本。不要对存有数据的实例执行 `docker compose down -v`。若需要定时备份，Linux 上可使用下方命令，`JIANSHENG_BACKUP_DIR` 必须是独立的绝对路径。脚本会按保留天数清理该目录中匹配的旧备份，示例为 14 天。

```sh
JIANSHENG_PG_CONTAINER="$(docker compose ps -q postgres)" \
JIANSHENG_BACKUP_DIR=/srv/fitness-backups bash scripts/backup-db.sh 14
```

备份含账号、训练记录及认证数据，请加密保存并限制访问。定期使用 `gzip -t` 校验备份，在单独的 PostgreSQL 16 空库用 `psql -v ON_ERROR_STOP=1` 导入解压后的 SQL，核对迁移、用户与训练条数。数据库备份不包含设备上待同步的记录。

## Android

安装 JDK 21、Android SDK 35，设置 `JAVA_HOME`、`ANDROID_HOME`。复制 `apps/web/.env.android.example` 到 `apps/web/.env.android`，填入自己的 `VITE_API_BASE_URL`（仅 HTTPS 来源），保证它与后端和代理配置匹配。`VITE_` 变量会进入包内，切勿填写凭据。以下命令从仓库根目录开始：

```sh
pnpm android:sync
cd apps/web/android
./gradlew -PselfHosted :app:assembleDebug :app:testDebugUnitTest
```

Windows 使用 `gradlew.bat`。`-PselfHosted` 给应用 ID 加 `.selfhosted` 后缀，便于与官方安装包共存。自建签名无法覆盖官方签名；不要为试装而卸载有未同步记录的应用。不同实例请使用彼此独立的安装身份和存储，避免把已有安装的数据发送到另一台服务器。

- 发布自签名包：在 `apps/web/android/keystore.properties` 设置 `storeFile`、`storePassword`、`keyAlias` 和 `keyPassword`，妥善保留自己的签名，执行 `./gradlew -PselfHosted -PsignRelease :app:assembleRelease`。不带 `-PsignRelease` 时不会加载该文件。发布前清除测试用的 `VITE_API_BASE_URL` 环境覆盖，使用 `.env.android` 重新同步。
- 自托管默认关闭应用更新。自己分发 APK 时，可在 `.env.android` 设置 `VITE_APK_UPDATES=1` 重新构建。客户端只使用已配置 HTTPS 来源下的 `/downloads/`，会检查版本、大小、摘要、包名及签名。
- 更新包应保持相同的应用 ID 和签名证书，递增 `versionCode`，并保留 v1 签名。发布前用 Android SDK 的 `apksigner verify --verbose --print-certs <APK路径>` 核对签名方案和证书，再使用[清单生成器](../scripts/android-release.mjs)。生成器只做文件和配置检查，不负责验签。如需使用随附 Nginx 分发，在 `web` 服务下把自己的发布目录只读挂载到 `/releases`，先发布版本化 APK，再更新 `android-latest.json`。

## 测试

**API 测试会重置 `jiansheng_security_test`。** 请单独准备只用于测试的 PostgreSQL 16 实例，绑定回环地址。在 `apps/api/.env` 指向该实例，使用具备建库权限的独立角色或先创建测试库。不得将回环端口转发到业务数据库。

```sh
pnpm --filter @jiansheng/api db:generate
pnpm test:api
pnpm test:web
pnpm test:release
pnpm check:unused
pnpm lint
pnpm build
```

`test:release` 需要 JDK 的 `jar`。`build` 包含工作区类型检查和 Web 构建。可选的浏览器交互测试依赖 Python 3.12、Playwright 和 Chromium；`scripts/design_e2e.py` 在本机模拟 API。Android 设备测试只应使用专用模拟器。

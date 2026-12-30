# 简练 · Jianlian

**[打开网页版](https://jiansheng.touful.cn) · [下载 Android 0.3.1](https://jiansheng.touful.cn/downloads/jiansheng-v0.3.1-vc57.apk) · [观看《多推一个》](./media/jianlian.mp4) · [自己部署](./docs/development.md)**

简练帮你记住上次练了什么、用了多大重量、每组做了几个。**官方服务继续免费使用，无广告**。Android 和网页版共用账号，使用官方服务无需部署服务器。

## 一次训练怎么记

1. **选动作。** 常练的排在前面。上次卧推第一组是 60 kg × 8 次，今天推了 9 次，点一下「＋」再点「完成本组」，休息计时随即开始。
2. **继续练。** 首次登录需要联网。登录后遇到断网，训练先保存在本机；离线结束的训练会在恢复联网后自动尝试补传。换设备前请确认已同步。
3. **回头看。** 查看逐组历史、统计趋势或导出记录。除了重量和次数，也能记录计时动作和有氧训练。

[《多推一个》45 秒完整视频（MP4，27.4 MB）](https://github.com/touful/jianlian/raw/refs/heads/main/media/jianlian.mp4) · 含 AI 生成画面，使用演示数据。

## 用自己的 AI 复盘（可选）

在「我的 → MCP 接入」中生成私人令牌，选择格式，把配置导入你信任的兼容客户端。客户端需要支持远程 MCP 和自定义认证请求头。可以从这两句话开始：

> 对比我最近两次卧推。哪些组多做了，哪些组少做了？如果要判断下次能否加重，还需要知道什么？

> 下周一、三、五各有 45 分钟，想重点练胸。结合我已有的训练日类型，先给出草案，等我确认再排进日历。

MCP 可读取已同步的训练成绩，可修改未来排期、日类型说明和组间休息设置。**完整配置含私人令牌**，请勿贴进对话、公开仓库或截图。第三方 AI 服务可能收费，训练建议仅供参考。详见 [MCP 使用与权限](./docs/mcp-tools.md)。

## 开发与自托管

自建实例有独立的账号和数据库，与官方服务互不同步。公开版基于 0.3.1，适合在空库上初始化。请先阅读 [本地运行、Docker 部署和 Android 构建](./docs/development.md)。

| 目录 | 内容 |
| --- | --- |
| [apps/web](./apps/web) | React、Vite、Capacitor，含 Android 原生工程、离线记录和休息提醒 |
| [apps/api](./apps/api) | Fastify、Prisma、PostgreSQL，含 REST、MCP、数据库迁移和系统动作目录 |
| [packages/shared](./packages/shared) | 两端共用的类型、训练规则、动作分类和计划逻辑 |
| [docker](./docker) | API 与 Web 镜像、Nginx 和容器配置 |

[训练与同步](./docs/training.md) · [计划与排期](./docs/planning.md) · [动作与统计](./docs/exercises-and-statistics.md) · [动作分类](./docs/exercise-classification.md) · [参与贡献](./CONTRIBUTING.md) · [安全反馈](./SECURITY.md)

## 许可

Copyright © 2026 touful。项目自有代码采用 [GNU AGPL v3.0](./LICENSE)（`AGPL-3.0-only`）。如果你修改后通过网络提供服务，请按第 13 条在界面中显著提供免费获取该版本对应源码的入口。第三方组件遵循[各自的许可](./THIRD_PARTY_NOTICES.md)。宣传片和微信收款图仅供展示，不纳入代码许可；项目名称和标识不授予官方背书或商标使用权。

## 赞助简练

如果简练让你记录训练更方便，欢迎用微信扫码支持我继续维护这个项目。赞助完全自愿，金额随心，不影响任何功能的使用。

<a href="./wechat-sponsor.png"><img src="./wechat-sponsor.png" alt="微信扫码赞助简练" width="320"></a>

点击图片可查看原图。付款前请核对收款人昵称 **touful**。

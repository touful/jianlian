# 许可与第三方声明

Copyright © 2026 touful。简练自有程序以 [GNU Affero General Public License v3.0 only](LICENSE) 发布，未提供担保。运行依赖的版本以 [pnpm-lock.yaml](pnpm-lock.yaml) 和 Android 工程的 Gradle 配置为准。第三方代码、字体和数据的权利归各自权利人，其许可继续适用。

## 随仓库分发的内容

| 组件 | 位置与许可 |
| --- | --- |
| 动作目录 | 英文动作元数据的来源、版本和 MIT 版权声明见 [参考说明](reference/README.md) 和 [exercises.txt](apps/web/public/third-party-notices/exercises.txt)。本仓库不包含上游应用或动作演示媒体。 |
| Capacitor | Android 工程模板、默认图标、启动图和基于模板制作的 Web 图标来自 Capacitor CLI。工程已适配简练的应用 ID、构建、存储、提醒与更新。模板、Android、Clipboard、Secure Storage 及其余插件许可见 [dependencies.txt](apps/web/public/third-party-notices/dependencies.txt)。请在独立发行时使用自己的品牌。 |
| 依赖补丁 | [patches](patches) 保留原文件路径和修改内容：Android 键盘输入编码、剪贴板敏感标记、Secure Storage 的同步写入检查。原组件保留各自 MIT 许可和署名。 |
| Gradle Wrapper | 脚本和包装器 JAR 随 Android 工程提供；保留包内原始声明及 [Apache-2.0 全文](apps/web/public/third-party-notices/gradle.txt)。 |
| 字体 | [Barlow Condensed](apps/web/public/fonts/OFL-Barlow.txt)、[Fraunces](apps/web/public/fonts/OFL-Fraunces.txt)、[JetBrains Mono](apps/web/public/fonts/OFL-JetBrainsMono.txt) 分别遵循 SIL OFL 1.1。 |

Web 客户端使用 React、React Router、Axios、Zustand、Lucide、Apache ECharts、ZRender、Tailwind CSS 等组件。[随应用复制的声明](apps/web/public/third-party-notices/dependencies.txt) 包含 Lucide 和 Feather 的声明、ECharts 的 LICENSE、NOTICE 及其 D3 许可。另行分发编译后的客户端或容器时，请按实际包含的依赖和基础镜像核对并保留适用声明。

## 项目展示素材

[宣传片《多推一个》](media/jianlian.mp4) 和 [微信赞助图](wechat-sponsor.png) 供本项目展示，不在 AGPL 代码许可范围内。未授予以项目官方身份提供服务、收款或推广的权利。发布自己的版本时，请移除或替换赞助信息，避免混淆服务提供者。

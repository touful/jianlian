# 动作目录来源与许可

## openGym

参考 DuarteSantos8/openGym 中注明为 MIT 的英文动作元数据。仓库不包含上游应用、翻译、图像或动画。

- 仓库：https://github.com/DuarteSantos8/openGym
- 固定提交：`f049465c1e4732c84e7077286dc99a66fdd2ed23`
- 获取日期：2026-10-08
- 源码 ZIP：https://codeload.github.com/DuarteSantos8/openGym/zip/f049465c1e4732c84e7077286dc99a66fdd2ed23
- ZIP SHA-256：`cc20da6de09f19eeb977e30b9b7828f19783e41608db76101ee4e416fa0f5d7a`

参考动作入口为 `frontend/src/lib/exercises-data.js`，本版本有 1,324 条。目录快照保留原 LICENSE 和 NOTICE.md；原项目代码为 AGPL-3.0，英文动作元数据注明来自 MIT 数据集。简练只参考动作名称与分类，以中文整理常见力量动作，不复用其应用代码、指导文本、翻译、图片或动画。原142项自有映射及sourceId位于`apps/api/prisma/catalog-expansion.ts`；0.2.42新增32项定义在`packages/shared/src/opengym-catalog.ts`，sourceId均仅追溯、不存数据库。当前目录说明见[动作与统计](../docs/exercises-and-statistics.md)。

本地快照由 .gitignore 排除，Docker 构建由 .dockerignore 排除。Git 只保存本说明和简练自己的动作目录；换机器时从上述固定 ZIP 解压至本目录下的 `openGym/`，不要覆盖为未核对的新版本。

### 英文动作元数据许可

以下MIT声明原收录于已合并的目录维护文档，在此保留；上游权利说明见固定版本的[NOTICE.md](https://github.com/DuarteSantos8/openGym/blob/f049465c1e4732c84e7077286dc99a66fdd2ed23/NOTICE.md)，媒体权利不由这段数据许可代替。

```text
MIT License
Copyright (c) 2026 Hasan Emir Yıldırım

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation and data files (the "Software"),
to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

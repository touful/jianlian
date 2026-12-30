# 系统动作分类核对表

本表由`apps/api/prisma/seed-data.ts`的`SYSTEM_EXERCISES`展开，默认配置来自shared显式映射。**序号不是数据库ID**；旧243项及0.2.38新增19项均保持原定义，0.2.38基线262项；0.2.42已发布OpenGym增量32项后为294项；0.2.43功能性/活动度再补23项至317项。不是线上实时目录，也不自动执行seed。

- 主分类保留原八类；肌肉标签用于精准查找，不估算次要肌肉有效组或刺激比例。
- 原142项扩展的固定来源ID见`catalog-expansion.ts`，英文器械/目标元数据见[固定参考](../reference/README.md)。本表中文标签是有限人工整理，不复用动作指导文本/图片。
- 新增名称以器械/姿势明确区分。绳索肩外旋参考0235；死虫式0276；壶铃摆荡0549；站姿小腿拉伸1398。其余是本轮明确限定的通用动作定义：肩胛俯卧撑是肩胛前伸/后缩而非另一个卧推；鸟狗式按交替伸臂腿次数；Pallof按绳索水平抗旋转推举次数；弹力带侧向走按迈步次数，不记距离。悬垂为自重静态握持、农夫静态持握为原地双哑铃单只重量，不含行走。单腿站立默认平衡，拉伸默认柔韧；记录可明确调整本次用途。
- 杠铃滚腹的杠铃是滚轮/支点（固定参考0084），默认自重而非以器具质量计负重。旧20kg等数值保留、解释为未知，不自动变附加；不计容量或重量纪录。
- 负重平板直接用既有平板支撑的“附加负重”，不重复建条目。哑铃高脚杯深蹲与壶铃版、固定器械站姿提踵与自重版分开。俯卧腿弯举与旧“腿弯举”的姿势证据不足，不补误导别名；0573是lever back extension而非罗马椅/山羊挺身，本轮另以0488 hyperextension (on bench)核对并新增自重罗马椅背伸，旧器械背伸不改。
- `external`外部负重，`bodyweight`自重且可另录附加，`assistance`正辅助配重，`bandResistance`不用kg的带阻力，`none`负荷不适用；其余可选负荷详见[训练指南](training.md)。旧项公斤口径保留个人既有习惯，不擅自定义单只/双只，新增壶铃默认总重量，哑铃静态持握单只；记录保存当次口径。

| 序号 | 动作 | 主类 | 器械 | 肌肉搜索标签 | 方式 | 负荷 | 用途 | 公斤口径 | 别名 |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 卧推 | 胸 | 杠铃 | 胸肌 | reps | external | resistance | unspecified | 平板卧推 |
| 2 | 上斜卧推 | 胸 | 杠铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 3 | 哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 4 | 哑铃飞鸟 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 5 | 绳索夹胸 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 6 | 引体向上 | 背 | 自重 | 背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 7 | 高位下拉 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | 下拉 |
| 8 | 杠铃划船 | 背 | 杠铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 9 | 坐姿划船 | 背 | 绳索 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 10 | 单臂哑铃划船 | 背 | 哑铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 11 | 杠铃推举 | 肩 | 杠铃 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 12 | 哑铃推举 | 肩 | 哑铃 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 13 | 侧平举 | 肩 | 哑铃 | 肩中束 | reps | external | resistance | unspecified | — |
| 14 | 俯身飞鸟 | 肩 | 哑铃 | 肩后束、上背 | reps | external | resistance | unspecified | — |
| 15 | 深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 16 | 腿举 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 17 | 腿屈伸 | 腿 | 固定器械 | 股四头肌 | reps | external | resistance | unspecified | — |
| 18 | 腿弯举 | 腿 | 固定器械 | 腘绳肌 | reps | external | resistance | unspecified | — |
| 19 | 罗马尼亚硬拉 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 20 | 硬拉 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 21 | 杠铃弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 22 | 哑铃弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 23 | 锤式弯举 | 肱二头 | 哑铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 24 | 绳索下压 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 25 | 窄距卧推 | 肱三头 | 杠铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 26 | 臂屈伸 | 肱三头 | 自重 | 肱三头肌 | reps | bodyweight | resistance | unspecified | — |
| 27 | 卷腹 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 28 | 悬垂举腿 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 29 | 平板支撑 | 核心 | 自重 | 核心稳定、腹肌 | timed | bodyweight | resistance | unspecified | — |
| 30 | 上斜哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 31 | 下斜哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 32 | 史密斯卧推 | 胸 | 史密斯 | 胸肌 | reps | external | resistance | unspecified | — |
| 33 | 史密斯上斜卧推 | 胸 | 史密斯 | 胸肌 | reps | external | resistance | unspecified | — |
| 34 | 器械推胸 | 胸 | 固定器械 | 胸肌 | reps | external | resistance | unspecified | — |
| 35 | 蝴蝶机夹胸 | 胸 | 固定器械 | 胸肌 | reps | external | resistance | unspecified | 器械飞鸟、夹胸机 |
| 36 | 俯卧撑 | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 37 | 上斜哑铃飞鸟 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 38 | 窄握高位下拉 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | — |
| 39 | 反握高位下拉 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | — |
| 40 | 胸托划船 | 背 | 固定器械 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 41 | T杠划船 | 背 | 杠铃 | 上背、背阔肌 | reps | external | resistance | unspecified | T杆划船、地雷管划船 |
| 42 | 器械划船 | 背 | 固定器械 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 43 | 直臂下压 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | — |
| 44 | 反手引体向上 | 背 | 自重 | 背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 45 | 单臂绳索划船 | 背 | 绳索 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 46 | 宽握坐姿划船 | 背 | 绳索 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 47 | 器械推肩 | 肩 | 固定器械 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 48 | 绳索侧平举 | 肩 | 绳索 | 肩中束 | reps | external | resistance | unspecified | — |
| 49 | 器械侧平举 | 肩 | 固定器械 | 肩中束 | reps | external | resistance | unspecified | — |
| 50 | 反向蝴蝶机 | 肩 | 固定器械 | 肩后束、上背 | reps | external | resistance | unspecified | 反向飞鸟、器械后束飞鸟 |
| 51 | 面拉 | 肩 | 绳索 | 肩后束、上背 | reps | external | resistance | unspecified | 绳索面拉 |
| 52 | 阿诺德推举 | 肩 | 哑铃 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 53 | 哑铃前平举 | 肩 | 哑铃 | 肩前束 | reps | external | resistance | unspecified | — |
| 54 | 哑铃耸肩 | 肩 | 哑铃 | 斜方肌 | reps | external | resistance | unspecified | — |
| 55 | 前蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 56 | 哈克深蹲 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 57 | 史密斯深蹲 | 腿 | 史密斯 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 58 | 保加利亚分腿蹲 | 腿 | 哑铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 59 | 哑铃箭步蹲 | 腿 | 哑铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 60 | 杠铃臀推 | 腿 | 杠铃 | 臀部 | reps | external | resistance | unspecified | 臀推 |
| 61 | 臀桥 | 腿 | 自重 | 臀部 | reps | bodyweight | resistance | unspecified | — |
| 62 | 器械髋外展 | 腿 | 固定器械 | 臀部、髋外展肌 | reps | external | resistance | unspecified | 腿外展、开腿 |
| 63 | 器械髋内收 | 腿 | 固定器械 | 大腿内侧 | reps | external | resistance | unspecified | 腿内收、夹腿 |
| 64 | 站姿提踵 | 腿 | 固定器械 | 小腿 | reps | external | resistance | unspecified | — |
| 65 | 坐姿提踵 | 腿 | 固定器械 | 小腿 | reps | external | resistance | unspecified | — |
| 66 | 高脚杯深蹲 | 腿 | 哑铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 67 | 哑铃罗马尼亚硬拉 | 腿 | 哑铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 68 | 相扑硬拉 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 69 | 坐姿腿弯举 | 腿 | 固定器械 | 腘绳肌 | reps | external | resistance | unspecified | — |
| 70 | 单腿腿举 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 71 | 上斜哑铃弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 72 | 牧师凳弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 73 | 绳索弯举 | 肱二头 | 绳索 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 74 | 集中弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 75 | 反握杠铃弯举 | 肱二头 | 杠铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 76 | 器械弯举 | 肱二头 | 固定器械 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 77 | 直杆下压 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 78 | 过顶绳索臂屈伸 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 79 | 仰卧杠铃臂屈伸 | 肱三头 | 杠铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 80 | 单臂绳索下压 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 81 | 哑铃颈后臂屈伸 | 肱三头 | 哑铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 82 | 哑铃俯身臂屈伸 | 肱三头 | 哑铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 83 | 绳索卷腹 | 核心 | 绳索 | 腹肌 | reps | external | resistance | unspecified | — |
| 84 | 反向卷腹 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 85 | 健腹轮 | 核心 | 自重 | 核心稳定、腹肌 | reps | bodyweight | resistance | unspecified | 腹肌轮 |
| 86 | 仰卧举腿 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 87 | 器械卷腹 | 核心 | 固定器械 | 腹肌 | reps | external | resistance | unspecified | — |
| 88 | 倒蹬腿举 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 89 | 上斜器械推胸 | 胸 | 固定器械 | 胸肌 | reps | external | resistance | unspecified | — |
| 90 | 上斜器械推肩 | 肩 | 固定器械 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 91 | 辅助引体向上 | 背 | 固定器械 | 背阔肌 | reps | assistance | resistance | stack | — |
| 92 | 下斜杠铃卧推 | 胸 | 杠铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 93 | 宽握杠铃卧推 | 胸 | 杠铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 94 | 史密斯下斜卧推 | 胸 | 史密斯 | 胸肌 | reps | external | resistance | unspecified | — |
| 95 | 绳索卧推 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 96 | 上斜绳索卧推 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 97 | 下斜绳索卧推 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 98 | 低位绳索夹胸 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 99 | 高位绳索夹胸 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 100 | 仰卧绳索飞鸟 | 胸 | 绳索 | 胸肌 | reps | external | resistance | unspecified | — |
| 101 | 下斜哑铃飞鸟 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 102 | 对握哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 103 | 单臂哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 104 | 上斜单臂哑铃卧推 | 胸 | 哑铃 | 胸肌 | reps | external | resistance | unspecified | — |
| 105 | 下斜器械推胸 | 胸 | 固定器械 | 胸肌 | reps | external | resistance | unspecified | — |
| 106 | 辅助双杠臂屈伸 | 胸 | 固定器械 | 胸肌 | reps | assistance | resistance | stack | — |
| 107 | 双杠臂屈伸（胸） | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 108 | 宽距俯卧撑 | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 109 | 弓箭俯卧撑 | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 110 | 墙壁俯卧撑 | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 111 | 悬吊俯卧撑 | 胸 | 悬吊 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 112 | 对握引体向上 | 背 | 自重 | 背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 113 | 宽握引体向上 | 背 | 自重 | 背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 114 | 肩胛引体向上 | 背 | 自重 | 斜方肌、上背 | reps | bodyweight | resistance | unspecified | — |
| 115 | 弓箭引体向上 | 背 | 自重 | 背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 116 | 悬吊划船 | 背 | 悬吊 | 上背、背阔肌 | reps | bodyweight | resistance | unspecified | — |
| 117 | 反握杠铃划船 | 背 | 杠铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 118 | 潘德雷划船 | 背 | 杠铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 119 | 史密斯划船 | 背 | 史密斯 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 120 | 单臂杠铃划船 | 背 | 杠铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 121 | 双臂哑铃划船 | 背 | 哑铃 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 122 | 单臂绳索下拉 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | — |
| 123 | 对握高位下拉 | 背 | 绳索 | 背阔肌 | reps | external | resistance | unspecified | — |
| 124 | 绳索对握划船 | 背 | 绳索 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 125 | 高位绳索划船 | 背 | 绳索 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 126 | 高位器械划船 | 背 | 固定器械 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 127 | 单臂器械划船 | 背 | 固定器械 | 上背、背阔肌 | reps | external | resistance | unspecified | — |
| 128 | 器械高位下拉 | 背 | 固定器械 | 背阔肌 | reps | external | resistance | unspecified | — |
| 129 | 器械上拉 | 背 | 固定器械 | 背阔肌 | reps | external | resistance | unspecified | — |
| 130 | 哑铃上拉 | 背 | 哑铃 | 背阔肌 | reps | external | resistance | unspecified | — |
| 131 | 器械背伸 | 背 | 固定器械 | 下背 | reps | external | resistance | unspecified | — |
| 132 | 杠铃前平举 | 肩 | 杠铃 | 肩前束 | reps | external | resistance | unspecified | — |
| 133 | 绳索前平举 | 肩 | 绳索 | 肩前束 | reps | external | resistance | unspecified | — |
| 134 | 绳索反向飞鸟 | 肩 | 绳索 | 肩后束、上背 | reps | external | resistance | unspecified | — |
| 135 | 上斜俯卧哑铃飞鸟 | 肩 | 哑铃 | 肩后束、上背 | reps | external | resistance | unspecified | — |
| 136 | 上斜俯卧哑铃Y举 | 肩 | 哑铃 | 斜方肌、上背 | reps | external | resistance | unspecified | — |
| 137 | 上斜俯卧哑铃T举 | 肩 | 哑铃 | 斜方肌、上背 | reps | external | resistance | unspecified | — |
| 138 | 坐姿哑铃侧平举 | 肩 | 哑铃 | 肩中束 | reps | external | resistance | unspecified | — |
| 139 | 支撑单臂哑铃侧平举 | 肩 | 哑铃 | 肩中束 | reps | external | resistance | unspecified | — |
| 140 | 单臂哑铃推举 | 肩 | 哑铃 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 141 | 站姿哑铃推举 | 肩 | 哑铃 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 142 | 绳索推肩 | 肩 | 绳索 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 143 | 史密斯推肩 | 肩 | 史密斯 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 144 | 单臂器械推肩 | 肩 | 固定器械 | 肩前束、肩中束 | reps | external | resistance | unspecified | — |
| 145 | 杠铃直立划船 | 肩 | 杠铃 | 肩中束 | reps | external | resistance | unspecified | — |
| 146 | 哑铃直立划船 | 肩 | 哑铃 | 肩中束 | reps | external | resistance | unspecified | — |
| 147 | 绳索直立划船 | 肩 | 绳索 | 肩中束 | reps | external | resistance | unspecified | — |
| 148 | 杠铃耸肩 | 肩 | 杠铃 | 斜方肌 | reps | external | resistance | unspecified | — |
| 149 | 史密斯耸肩 | 肩 | 史密斯 | 斜方肌 | reps | external | resistance | unspecified | — |
| 150 | 绳索耸肩 | 肩 | 绳索 | 斜方肌 | reps | external | resistance | unspecified | — |
| 151 | 器械耸肩 | 肩 | 固定器械 | 斜方肌 | reps | external | resistance | unspecified | — |
| 152 | 杠铃箱式深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 153 | 高杠深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 154 | 低杠深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 155 | 泽奇深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 156 | 杠铃过顶深蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 157 | 史密斯相扑深蹲 | 腿 | 史密斯 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 158 | 史密斯哈克深蹲 | 腿 | 史密斯 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 159 | 史密斯前蹲 | 腿 | 史密斯 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 160 | 杠铃箭步蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 161 | 杠铃后撤箭步蹲 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 162 | 杠铃侧弓步 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 163 | 哑铃登阶 | 腿 | 哑铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 164 | 杠铃登阶 | 腿 | 杠铃 | 股四头肌、臀部 | reps | external | resistance | unspecified | — |
| 165 | 悬吊分腿蹲 | 腿 | 悬吊 | 股四头肌、臀部 | reps | bodyweight | resistance | unspecified | — |
| 166 | 手枪深蹲 | 腿 | 自重 | 股四头肌、臀部 | reps | bodyweight | resistance | unspecified | — |
| 167 | 杠铃早安式 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 168 | 架上硬拉 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 169 | 杠铃直腿硬拉 | 腿 | 杠铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 170 | 哑铃硬拉 | 腿 | 哑铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 171 | 单腿哑铃硬拉 | 腿 | 哑铃 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 172 | 史密斯硬拉 | 腿 | 史密斯 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 173 | 绳索拉臀 | 腿 | 绳索 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 174 | 绳索后踢腿 | 腿 | 绳索 | 臀部 | reps | external | resistance | unspecified | — |
| 175 | 绳索髋内收 | 腿 | 绳索 | 大腿内侧 | reps | external | resistance | unspecified | 绳索夹腿 |
| 176 | 跪姿器械腿弯举 | 腿 | 固定器械 | 腘绳肌 | reps | external | resistance | unspecified | — |
| 177 | 北欧腿弯举 | 腿 | 自重 | 腘绳肌 | reps | bodyweight | resistance | unspecified | — |
| 178 | 器械反向挺身 | 腿 | 固定器械 | 臀部、腘绳肌 | reps | external | resistance | unspecified | — |
| 179 | 杠铃站姿提踵 | 腿 | 杠铃 | 小腿 | reps | external | resistance | unspecified | — |
| 180 | 哑铃站姿提踵 | 腿 | 哑铃 | 小腿 | reps | external | resistance | unspecified | — |
| 181 | 史密斯站姿提踵 | 腿 | 史密斯 | 小腿 | reps | external | resistance | unspecified | — |
| 182 | 腿举机提踵 | 腿 | 固定器械 | 小腿 | reps | external | resistance | unspecified | — |
| 183 | 单腿哑铃提踵 | 腿 | 哑铃 | 小腿 | reps | external | resistance | unspecified | — |
| 184 | 曲杆弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 185 | 窄握曲杆弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 186 | 反握曲杆弯举 | 肱二头 | 杠铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 187 | 曲杆蜘蛛弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 188 | 哑铃牧师凳弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 189 | 绳索牧师凳弯举 | 肱二头 | 绳索 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 190 | 单臂绳索弯举 | 肱二头 | 绳索 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 191 | 绳索锤式弯举 | 肱二头 | 绳索 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 192 | 反握绳索弯举 | 肱二头 | 绳索 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 193 | 高位绳索弯举 | 肱二头 | 绳索 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 194 | 上斜哑铃锤式弯举 | 肱二头 | 哑铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 195 | 交叉哑铃锤式弯举 | 肱二头 | 哑铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 196 | 佐特曼弯举 | 肱二头 | 哑铃 | 肱二头肌、前臂 | reps | external | resistance | unspecified | — |
| 197 | 交替哑铃弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 198 | 坐姿哑铃弯举 | 肱二头 | 哑铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 199 | 杠铃拖曳弯举 | 肱二头 | 杠铃 | 肱二头肌 | reps | external | resistance | unspecified | — |
| 200 | V杆下压 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 201 | 反握绳索下压 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 202 | 仰卧绳索臂屈伸 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 203 | 上斜绳索臂屈伸 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 204 | 单臂过顶绳索臂屈伸 | 肱三头 | 绳索 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 205 | 仰卧哑铃臂屈伸 | 肱三头 | 哑铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 206 | 站姿哑铃臂屈伸 | 肱三头 | 哑铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 207 | 上斜曲杆臂屈伸 | 肱三头 | 杠铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 208 | 坐姿曲杆臂屈伸 | 肱三头 | 杠铃 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 209 | 史密斯窄距卧推 | 肱三头 | 史密斯 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 210 | 器械臂屈伸 | 肱三头 | 固定器械 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 211 | 器械下压臂屈伸 | 肱三头 | 固定器械 | 肱三头肌 | reps | external | resistance | unspecified | — |
| 212 | 凳上臂屈伸 | 肱三头 | 自重 | 肱三头肌 | reps | bodyweight | resistance | unspecified | — |
| 213 | 吊环臂屈伸 | 肱三头 | 悬吊 | 肱三头肌 | reps | bodyweight | resistance | unspecified | — |
| 214 | 自行车卷腹 | 核心 | 自重 | 腹斜肌 | reps | bodyweight | resistance | unspecified | — |
| 215 | 交替触踝卷腹 | 核心 | 自重 | 腹斜肌 | reps | bodyweight | resistance | unspecified | — |
| 216 | 侧卷腹 | 核心 | 自重 | 腹斜肌 | reps | bodyweight | resistance | unspecified | — |
| 217 | 俄罗斯转体 | 核心 | 自重 | 腹斜肌 | reps | bodyweight | resistance | unspecified | — |
| 218 | 绳索伐木 | 核心 | 绳索 | 腹斜肌 | reps | external | resistance | unspecified | — |
| 219 | 绳索侧屈 | 核心 | 绳索 | 腹斜肌 | reps | external | resistance | unspecified | — |
| 220 | 哑铃侧屈 | 核心 | 哑铃 | 腹斜肌 | reps | external | resistance | unspecified | — |
| 221 | 绳索反向卷腹 | 核心 | 绳索 | 腹肌 | reps | external | resistance | unspecified | — |
| 222 | 坐姿绳索卷腹 | 核心 | 绳索 | 腹肌 | reps | external | resistance | unspecified | — |
| 223 | 悬垂提膝 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 224 | 双杠举腿 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 225 | 杠铃滚腹 | 核心 | 杠铃 | 核心稳定、腹肌 | reps | bodyweight | resistance | unspecified | — |
| 226 | 屈膝卷腹 | 核心 | 自重 | 腹肌 | reps | bodyweight | resistance | unspecified | — |
| 227 | 平板支撑交替拍肩 | 核心 | 自重 | 核心稳定、腹肌 | reps | bodyweight | resistance | unspecified | — |
| 228 | 杠铃腕弯举 | 其他 | 杠铃 | 前臂 | reps | external | resistance | unspecified | — |
| 229 | 反握杠铃腕弯举 | 其他 | 杠铃 | 前臂 | reps | external | resistance | unspecified | — |
| 230 | 绳索腕弯举 | 其他 | 绳索 | 前臂 | reps | external | resistance | unspecified | — |
| 231 | 反握绳索腕弯举 | 其他 | 绳索 | 前臂 | reps | external | resistance | unspecified | — |
| 232 | 史密斯腕弯举 | 其他 | 史密斯 | 前臂 | reps | external | resistance | unspecified | — |
| 233 | 器械握力训练 | 其他 | 固定器械 | 前臂 | reps | external | resistance | unspecified | — |
| 234 | 侧桥 | 核心 | 自重 | 腹斜肌 | timed | bodyweight | resistance | unspecified | — |
| 235 | 靠墙静蹲 | 腿 | 自重 | 股四头肌 | timed | bodyweight | resistance | unspecified | — |
| 236 | 跑步 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 237 | 步行 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 238 | 骑行 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 239 | 游泳 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 240 | 划船机 | 其他 | 固定器械 | — | cardio | none | cardio | unspecified | — |
| 241 | 椭圆机 | 其他 | 固定器械 | — | cardio | none | cardio | unspecified | — |
| 242 | 登阶/爬楼 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 243 | 跳绳 | 其他 | 其他 | — | cardio | none | cardio | unspecified | — |
| 244 | 绳索肩外旋 | 肩 | 绳索 | 肩袖 | reps | external | resistance | unspecified | — |
| 245 | 弹力带肩外旋 | 肩 | 弹力带 | 肩袖 | reps | bandResistance | resistance | unspecified | — |
| 246 | 肩胛俯卧撑 | 肩 | 自重 | 前锯肌 | reps | bodyweight | resistance | unspecified | — |
| 247 | 死虫式 | 核心 | 自重 | 核心稳定、腹肌 | reps | bodyweight | resistance | unspecified | — |
| 248 | 鸟狗式 | 核心 | 自重 | 核心稳定、下背、臀部 | reps | bodyweight | resistance | unspecified | — |
| 249 | 绳索抗旋转推举（Pallof推举） | 核心 | 绳索 | 核心稳定、腹肌 | reps | external | resistance | unspecified | Pallof press、帕洛夫推举、抗旋转推举 |
| 250 | 靠墙胫骨前肌抬脚尖 | 腿 | 自重 | 胫骨前肌 | reps | bodyweight | resistance | unspecified | 胫骨前肌提踵、抬脚尖 |
| 251 | 自重悬垂 | 其他 | 自重 | 前臂 | timed | bodyweight | resistance | unspecified | — |
| 252 | 农夫静态持握（哑铃） | 其他 | 哑铃 | 前臂 | timed | external | resistance | perHand | — |
| 253 | 徒手深蹲 | 腿 | 自重 | 股四头肌、臀部 | reps | bodyweight | resistance | unspecified | — |
| 254 | 跪姿俯卧撑 | 胸 | 自重 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 255 | 自重站姿提踵 | 腿 | 自重 | 小腿 | reps | bodyweight | resistance | unspecified | — |
| 256 | 弹力带划船 | 背 | 弹力带 | 上背、背阔肌 | reps | bandResistance | resistance | unspecified | — |
| 257 | 弹力带侧向走 | 腿 | 弹力带 | 臀部、髋外展肌 | reps | bandResistance | resistance | unspecified | — |
| 258 | 壶铃高脚杯深蹲 | 腿 | 壶铃 | 股四头肌、臀部 | reps | external | resistance | total | — |
| 259 | 壶铃硬拉 | 腿 | 壶铃 | 臀部、腘绳肌 | reps | external | resistance | total | — |
| 260 | 壶铃摆荡 | 腿 | 壶铃 | 臀部、腘绳肌 | reps | external | resistance | total | — |
| 261 | 单腿站立 | 腿 | 自重 | 核心稳定、髋外展肌 | timed | none | balance | unspecified | — |
| 262 | 站姿小腿拉伸 | 腿 | 自重 | 小腿 | timed | none | mobility | unspecified | — |
| 263 | 弹力带卧推 | 胸 | 弹力带 | 胸肌 | reps | bandResistance | resistance | unspecified | — |
| 264 | 窄握弹力带下拉 | 背 | 弹力带 | 背阔肌 | reps | bandResistance | resistance | unspecified | — |
| 265 | 弹力带前平举 | 肩 | 弹力带 | 肩前束 | reps | bandResistance | resistance | unspecified | — |
| 266 | 弹力带反向飞鸟 | 肩 | 弹力带 | 肩后束、上背 | reps | bandResistance | resistance | unspecified | — |
| 267 | 弹力带推肩 | 肩 | 弹力带 | 肩前束、肩中束 | reps | bandResistance | resistance | unspecified | — |
| 268 | 交替弹力带弯举 | 肱二头 | 弹力带 | 肱二头肌 | reps | bandResistance | resistance | unspecified | — |
| 269 | 弹力带侧向臂屈伸 | 肱三头 | 弹力带 | 肱三头肌 | reps | bandResistance | resistance | unspecified | — |
| 270 | 弹力带深蹲 | 腿 | 弹力带 | 股四头肌、臀部 | reps | bandResistance | resistance | unspecified | — |
| 271 | 弹力带直腿硬拉 | 腿 | 弹力带 | 臀部、腘绳肌、下背 | reps | bandResistance | resistance | unspecified | — |
| 272 | 弹力带抗旋转推举 | 核心 | 弹力带 | 核心稳定、腹肌 | reps | bandResistance | resistance | unspecified | 弹力带Pallof推举、弹力带帕洛夫推举 |
| 273 | 弹力带辅助引体向上 | 背 | 弹力带 | 背阔肌 | reps | bandAssistance | resistance | unspecified | — |
| 274 | 坐姿弹力带髋外展 | 腿 | 弹力带 | 臀部、髋外展肌 | reps | bandResistance | resistance | unspecified | — |
| 275 | 单臂壶铃地板卧推 | 胸 | 壶铃 | 胸肌 | reps | external | resistance | total | — |
| 276 | 单臂壶铃划船 | 背 | 壶铃 | 上背、背阔肌 | reps | external | resistance | total | — |
| 277 | 单臂壶铃侧向推举 | 肩 | 壶铃 | 肩前束、肩中束 | reps | external | resistance | total | — |
| 278 | 壶铃前蹲 | 腿 | 壶铃 | 股四头肌、臀部 | reps | external | resistance | total | — |
| 279 | 壶铃悬垂翻举 | 腿 | 壶铃 | 臀部、腘绳肌 | reps | external | resistance | total | — |
| 280 | 单臂壶铃抓举 | 肩 | 壶铃 | 肩中束、斜方肌 | reps | external | resistance | total | — |
| 281 | 壶铃风车 | 核心 | 壶铃 | 腹斜肌、核心稳定 | reps | external | resistance | total | — |
| 282 | 壶铃土耳其起立（深蹲式） | 腿 | 壶铃 | 臀部、股四头肌、核心稳定 | reps | external | resistance | total | — |
| 283 | 健身球卷腹 | 核心 | 健身球 | 腹肌 | reps | bodyweight | resistance | unspecified | 瑞士球卷腹 |
| 284 | 健身球收膝 | 核心 | 健身球 | 腹肌、核心稳定 | reps | bodyweight | resistance | unspecified | — |
| 285 | 健身球反向挺身 | 腿 | 健身球 | 臀部、腘绳肌 | reps | bodyweight | resistance | unspecified | — |
| 286 | 健身球俯卧撑 | 胸 | 健身球 | 胸肌 | reps | bodyweight | resistance | unspecified | — |
| 287 | 药球过顶砸地 | 背 | 药球 | 上背、核心稳定 | reps | external | resistance | total | — |
| 288 | 药球胸前传球 | 胸 | 药球 | 胸肌 | reps | external | resistance | total | — |
| 289 | 药球窄距俯卧撑 | 肱三头 | 药球 | 肱三头肌、胸肌 | reps | bodyweight | resistance | unspecified | — |
| 290 | 半球平衡球俯卧撑 | 胸 | 半球平衡球 | 胸肌 | reps | bodyweight | resistance | unspecified | BOSU俯卧撑 |
| 291 | 半球平衡球深蹲 | 腿 | 半球平衡球 | 股四头肌、臀部 | reps | bodyweight | resistance | unspecified | BOSU深蹲 |
| 292 | 六角杠硬拉 | 腿 | 六角杠 | 臀部、腘绳肌、股四头肌 | reps | external | resistance | total | 陷阱杠硬拉、Trap bar deadlift |
| 293 | 侧卧髋外展 | 腿 | 自重 | 髋外展肌、臀部 | reps | bodyweight | resistance | unspecified | — |
| 294 | 罗马椅背伸 | 背 | 自重 | 下背、臀部、腘绳肌 | reps | bodyweight | resistance | unspecified | 山羊挺身、罗马椅挺身 |

| 295 | 大腿单腿蹬伸训练器 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | 单腿蹬伸训练器 |
| 296 | 哈克提踵 | 腿 | 固定器械 | 小腿 | reps | external | resistance | unspecified | 哈克机提踵 |
| 297 | 面墙前臂滑墙 | 肩 | 自重 | 前锯肌、肩袖 | reps | none | mobility | unspecified | 前臂滑墙、面墙滑臂 |
| 298 | 哑铃反向腕弯举 | 其他 | 哑铃 | 前臂 | reps | external | resistance | perHand | 哑铃伸腕 |
| 299 | 上斜凳胸托哑铃划船 | 背 | 哑铃 | 上背、背阔肌 | reps | external | resistance | perHand | 哑铃胸托划船、上斜哑铃划船 |
| 300 | 徒手前后跨步回位 | 腿 | 自重 | 核心稳定、臀部 | reps | none | balance | unspecified | 前后跨步回位 |
| 301 | 徒手侧向跨步回位 | 腿 | 自重 | 核心稳定、髋外展肌 | reps | none | balance | unspecified | 侧向跨步回位 |
| 302 | 半跪姿髋屈肌拉伸 | 腿 | 自重 | 髋屈肌 | timed | none | mobility | unspecified | 半跪姿髂腰肌拉伸 |
| 303 | 站姿股四头肌拉伸 | 腿 | 自重 | 股四头肌 | timed | none | mobility | unspecified | — |
| 304 | 仰卧腘绳肌拉伸 | 腿 | 自重 | 腘绳肌 | timed | none | mobility | unspecified | — |
| 305 | 跪姿踝背屈前移 | 腿 | 自重 | 小腿 | reps | none | mobility | unspecified | 膝触墙活动、踝背屈活动 |
| 306 | 90/90坐姿转髋 | 腿 | 自重 | 臀部、髋外展肌、大腿内侧 | reps | none | mobility | unspecified | 90/90转髋、坐姿转髋 |
| 307 | 侧卧开书式 | 背 | 自重 | 上背、胸肌 | reps | none | mobility | unspecified | 开书式、胸椎旋转 |
| 308 | 双手农夫行走（哑铃） | 其他 | 哑铃 | 前臂、核心稳定 | timed | external | resistance | perHand | 双手农夫行走、农夫行走 |
| 309 | 单手农夫行走（哑铃） | 核心 | 哑铃 | 前臂、核心稳定、腹斜肌 | timed | external | resistance | total | 单手农夫行走、行李箱行走 |
| 310 | 侧卧哑铃肩外旋 | 肩 | 哑铃 | 肩袖 | reps | external | resistance | perHand | 侧卧肩外旋 |
| 311 | 哑铃腕弯举 | 其他 | 哑铃 | 前臂 | reps | external | resistance | perHand | 哑铃屈腕 |
| 312 | 哥本哈根支撑（屈膝） | 核心 | 自重 | 大腿内侧、腹斜肌、核心稳定 | timed | bodyweight | resistance | unspecified | 屈膝哥本哈根支撑、短杠杆哥本哈根支撑 |
| 313 | 健身球腿弯举 | 腿 | 健身球 | 腘绳肌、臀部 | reps | bodyweight | resistance | unspecified | 瑞士球腿弯举 |
| 314 | 反向北欧挺 | 腿 | 自重 | 股四头肌 | reps | bodyweight | resistance | unspecified | 反向北欧弯举 |
| 315 | 半跪姿单臂地雷管推举 | 肩 | 杠铃 | 肩前束、前锯肌、核心稳定 | reps | external | resistance | unspecified | 半跪姿地雷管推举、单臂地雷管推举 |
| 316 | 腰带深蹲 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | Belt squat |
| 317 | 钟摆深蹲 | 腿 | 固定器械 | 股四头肌、臀部 | reps | external | resistance | unspecified | 钟摆深蹲机、Pendulum squat |

## 功能性与活动度补充（0.2.43）

定义单源`packages/shared/src/functional-catalog.ts`。新增23项，八个主类和14器械枚举保持；新增髋屈肌搜索标签，髂腰肌作为检索词。仅补动作库，不改个人训练计划或默认加组。

- “大腿单腿蹬伸训练器”使用系统标准名称、器械与搜索标签。已有同名私人动作保留自己的 ID、设置和历史。
- 哈克提踵有独立的系统条目。
- 滑墙限定面向墙、前臂滑动，不是背靠墙天使。胸托哑铃划船不是原固定器械胸托划船；伸腕不是屈腕。前后/侧向跨步回位按单次迈出并收回计1次，不含深弓步/跳跃。分侧动作每侧单独记，勿自动翻倍；当前没有专用左右字段。
- 三种基础拉伸按每侧保持秒数、负荷不适用、用途柔韧；踝背屈前移、90/90转髋、开书式和前臂滑墙按完整来回次数、用途柔韧。基础跨步用途平衡/控制，不混力量组。
- 双手农夫行走按每只哑铃重量，单手按该手总重，计完成秒数，无距离/步数/配速，不记作普通步行，不产生公斤容量。原农夫静态持握仍只原地站立；新界面统一称计时，API既有`staticSeconds`字段仍表示抗阻计时秒数。
- 哥本哈根限定屈膝短杠杆静态支撑；动态髋抬升不别名并入。健身球腿弯举与收膝分开；反向北欧与北欧腿弯举分开。地雷管默认沿个人实际加片记重，不自动估算杠杆或整杠受力；腰带/钟摆/哈克等器械不跨机比较公斤。

来源核对只用于动作名称和区别，不复制指导、翻译或媒体。B站已打开并检查[滑墙](https://www.bilibili.com/video/BV1pC411s7R9/)、[哑铃伸腕](https://www.bilibili.com/video/BV1ri4y1L7V5/)、[胸托哑铃划船](https://www.bilibili.com/video/BV1NY411a7V5/)的部分画面；[单手农夫行走](https://www.bilibili.com/video/BV18V4y1S7ia/)、[哥本哈根支撑](https://www.bilibili.com/video/BV1My411v7Gf/)、[地雷管推举变式](https://www.bilibili.com/video/BV1JM4y1y7dm/)、[腰带深蹲](https://www.bilibili.com/video/BV19Z42127Ao/)核对公开页面。滑墙参考使用附加滚轴/带，不将其设为基础动作必需；地雷管越体示例不直接当成基础版定义。短视频标题功效不作为医疗或训练效果证据。

A-march/A-skip、跳箱/深蹲跳、战绳/雪橇/SkiErg等仍为后续专项语义设计，不伪装现有跳绳/步行/划船。保持当前训练范围，不为目录完整而新增高冲击课程。

## OpenGym器械对照与0.2.42补充

固定版本f049465c含1324条/28种器械标记；英文标记不是28种互斥物理器械，不能1324−262当成“缺1062个动作”。按名称、器械和模式核对常用缺口，新增32项来源ID逐个可追溯，未声称全部上游动作覆盖。编号263–294和全部默认参数见上表，来源ID见shared `opengym-catalog.ts`。不运行上游应用，不复制指导、翻译或媒体，MIT声明见[参考](../reference/README.md)。

| OpenGym标记 | 条目数 | 简练对应/缺口处理 |
| --- | ---: | --- |
| body weight | 325 | 自重；本轮补侧卧髋外展、罗马椅背伸，不导入所有角度/难度变体 |
| cable | 157 | 绳索，已有常用推拉/肩袖/核心；未逐条全收 |
| leverage machine | 81 | 固定器械，已有推胸/划船/腿弯举等；不把普通lever back extension别名成罗马椅 |
| assisted | 15 | 辅助配重归固定器械；人工辅助拉伸不能伪造成配重 |
| medicine ball | 13 | 新药球，补传球/砸地/窄距俯卧撑3项 |
| stability ball | 28 | 新健身球，补卷腹/收膝/反向挺身/俯卧撑4项 |
| band | 54 | 弹力带；新增11项（含带助力引体），不用公斤换算带阻力 |
| barbell | 154 | 杠铃，已有常用动作，不另分奥杆类型 |
| rope | 10 | 跳绳沿用现有rope心肺类型；战绳/攀绳尚未纳入，不能都记成跳绳 |
| dumbbell | 294 | 哑铃；现有卧推/划船/分腿蹲等，不为左右/角度重复导入 |
| ez barbell | 23 | 曲杆继续归杠铃，已有明确曲杆弯举/臂屈伸，不改旧ID/器械 |
| sled machine | 15 | 固定器械，已有腿举/倒蹬/哈克；不等于行走推雪橇 |
| upper body ergometer | 1 | 上肢功率车尚缺，现有cardioType未支持，暂不伪装骑行 |
| kettlebell | 41 | 壶铃原3项，新增8项推/拉/前蹲/翻举/抓举/风车/起立 |
| olympic barbell | 2 | 器具可归杠铃，专项抓举/挺举未新增，不把器械覆盖等同动作已收 |
| weighted | 36 | 负重是loadType而非单独器械；已有自重动作直接记录附加重量，不重复建条目 |
| bosu ball | 3 | 新半球平衡球，补俯卧撑/深蹲2项，别名BOSU；不推断平衡刺激或改用途 |
| resistance band | 7 | 与band统一弹力带，本轮补坐姿髋外展1项，其余未逐条全收 |
| roller | 8 | 泡沫轴等滚轮不等于健腹轮，独立分类/动作尚缺；恢复/拉伸定义不明确者暂不导入 |
| skierg machine | 1 | 滑雪机尚缺现有心肺项目支持，不伪装划船机 |
| hammer | 1 | 大锤训练尚缺，暂不加入公斤容量动作 |
| smith machine | 48 | 史密斯，已有推/拉/深蹲/硬拉/提踵等，不导入颈后等全部变体 |
| wheel roller | 2 | 自重健腹轮已收，杠铃滚腹保留既有定义，不以轮子质量记外部负荷 |
| stationary bike | 1 | 现有骑行心肺可记录；器械枚举仍其他，不改旧定义 |
| tire | 1 | 轮胎翻举尚缺，暂不把混合体能负荷强记普通重量×次数 |
| trap bar | 1 | 新六角杠及六角杠硬拉 |
| elliptical machine | 1 | 椭圆机固定器械+对应心肺项目已有 |
| stepmill machine | 1 | 登阶/爬楼心肺已有，器械沿用其他，不改既有项 |

新增全部默认按次数/抗阻，不是训练建议或技能安全评估。壶铃/六角杠/投掷药球以本次实际总外部公斤记录（单壶即单壶、双壶合计，不自动乘二），球支撑俯卧撑/卷腹为自重，药球重量不自动计入；带助力与带阻力分开，不自动估算受力或辅助公斤。静态保持请用现有计时模式，不把上游名称中的重复次数推成时长。新增项`legacyRecordProfile=null`，不赋予未知旧请求新含义。

未补齐清单有战绳/攀绳、上肢功率车、SkiErg、泡沫轴、大锤/轮胎等，需独立设计记录语义后再扩。不改旧器械定义，不清理重复私人动作。0.2.42已显式应用增量迁移；没有生产seed或媒体导入。

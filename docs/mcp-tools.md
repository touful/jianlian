# MCP接入与工具

简练 0.3.1 的 MCP 服务共**13个工具：10读、3写**，含`jianlian_get_exercise_history`及`list_exercises`的`ids`参数，写权限不变。训练记录只读；写入仅限本人未来日历排期、日类型计划说明/备注和个人组间歇设置，不读取手机待同步训练。业务规则见[计划与排期](planning.md)，统一统计口径见[动作与统计](exercises-and-statistics.md)。

> 自托管请把示例中的 `fitness.example.org` 换成自己的域名。使用官方免费服务时直接复制应用内配置。请勿在公开仓库、评论或截图中分享令牌。

## 接入与凭据

“我的 → MCP接入”生成长期私人Token，示例地址`https://fitness.example.org/mcp`，无状态远程Streamable HTTP，请求头`Authorization: Bearer <你的Token>`。适用于允许手动请求头的客户端，不提供OAuth发现；已有Token不必因新增工具重置，重新连接刷新列表。

Token可重复查看，重置、撤销或改密使旧值失效，普通退出不撤销MCP。Token和配置预览默认一起隐藏，复制仍含完整凭据；脱敏预览不能手动粘作真实配置；正常页只保留查看/隐藏和直接复制操作，不另加常驻显隐解释。只有主动复制失败才展开供手动选择；隐藏、后台及凭据变化使晚到复制回调失效。

App按以下格式输出，需合并现有配置，不覆盖其他服务：

| 选项 | 外层及常见位置 |
| --- | --- |
| JSON · 服务条目 | 单个`jianlian`条目，合入已有服务字典 |
| Claude Code | `mcpServers`、`type: http`，`.mcp.json` |
| Cursor | `mcpServers`、`url/headers`（省略type），`.cursor/mcp.json` |
| VS Code | `servers`、`type: http`，`.vscode/mcp.json` |
| Codex | `[mcp_servers.jianlian]`、`url/http_headers`，`config.toml` |

示例为完整JSON文件，Token用本人值替换；具体导入入口以客户端当前版本为准：

```json
{
  "mcpServers": {
    "jianlian": {
      "type": "http",
      "url": "https://fitness.example.org/mcp",
      "headers": { "Authorization": "Bearer <你的Token>" }
    }
  }
}
```

不要将Token放入URL、日志、截图或共享文档。服务端按SHA-256摘要鉴权，另用AES-256-GCM密文供本人登录查看，密钥从`JWT_ACCESS_SECRET`用途隔离派生；更换该Secret后旧摘要仍可鉴权，旧密文不可读，需重置才能查看。没有保存可还原值的历史Token也须手动重置。

0.2.42安全修复：Token明文读取在用户锁内复核会话；RPC只接受单条对象（不支持数组batch），进程级HTTP与实际工具执行分别最多全局8/同用户2，繁忙请稍后重试。实际任务未结束即使HTTP断连仍占执行额度。既有工具参数和Token不变，新增组间歇工具；写操作重试仍用原operationId/createdAt/参数。Android剪贴板敏感标记不能防止Android6–9后台App读取，复制永久Token应只在可信设备和输入环境进行。

## 查询工具

下表参数与服务端`inputSchema`一致；未列出的额外字段不接受。日期为`YYYY-MM-DD`、时区为IANA名称；读取区间起日包含、止日不含，先读当前目录/状态再决定写入。

| 工具 | 必填 | 可选/默认与结果 |
| --- | --- | --- |
| `jianlian_get_training_summary` | `fromDate,toDate,timeZone` | 最多365天；`groupBy=week`（可day）、`finishedOnly=false`。返回totals/periods/categories；周一起，边界周只计区间内记录 |
| `jianlian_get_exercise_records` | 无 | `exerciseIds`1–50、category、afterId、`limit=20`（最多50）。每动作一条同组重量/次数及workoutId/setId；历史全范围，含未结束 |
| `jianlian_get_exercise_history` | `exerciseId,timeZone` | `limit=5`次（最多20）、cursor（同list_workouts）、`finishedOnly=false`、`includeSetMetadata=false`。最近N次训练中仅该动作的逐组实际记录，按开始时间/ID倒序，不限日期范围；同次多次添加按条目顺序列出、保留原setNumber；每页2000动作条目/2000组上限，超限报错 |
| `jianlian_get_exercise_progress` | `exerciseId,timeZone` | `range=90d`（7d/30d/90d/180d/365d）、`finishedOnly=false`。含今天的完整日历窗口；按日返回独立maxWeight/maxReps、volume/setCount/workoutIds |
| `jianlian_list_workouts` | `timeZone` | fromDate/toDate同传或同省，最多90天、省略近90日；cursor、`limit=20`（最多50）、`hasSetsOnly=true`、`finishedOnly=false`、`includeDayTypes=false`。摘要无逐组，按开始时间/ID倒序 |
| `jianlian_get_day_training` | `date,timeZone` | afterId、`limit=5`（最多10）、`includeSetMetadata=false`、`includePlan=false`。含空/未结束训练，按ID升序；另返回当天安排 |
| `jianlian_get_workout` | `workoutId` | `includeSetMetadata=false`。一次完整逐组明细；非本人和不存在均返回不存在 |
| `jianlian_list_exercises` | 无 | ids（1–50；另返回missingIds，仅列ID本身不可见，不含被query/category筛掉的）、query（最多50字符）、category、afterId、`limit=20`（最多50）。id/name/category/recordMode/cardioType、器械/肌肉/别名/默认负荷用途口径、restSeconds；null跟随defaultRestSeconds |
| `jianlian_get_training_plan` | `timeZone` | fromDate/toDate同传或同省、省略今天起7天；`includePlanText=true`含正文、最多31天，false轻量、最多366天。`includeInactive=false`、`typeLimit=20`（最多50）、afterTypeId、`includeSchedule=true` |
| `jianlian_get_cycle_plans` | 无 | 最多100个规则，返回serverTime/today/editableFrom/timeZone；实际日期安排以training_plan为准 |

分析优先用汇总、批量纪录或单动作趋势；对比上次或安排下次重量/次数用单动作逐组历史，不逐个读取整次训练；具体组、组间时间再读明细，不为周报遍历所有动作历史。

### 分页、计划与口径

- records/list_exercises/get_day_training的`nextCursor`传`afterId`；training_plan的`nextTypeCursor`传`afterTypeId`；list_workouts的`nextCursor={startedAt,id}`原样传`cursor`。保持区间/筛选不变，直到null。
- 首屏默认日期计算后续页显式复用，避免午夜窗口漂移。跨页不是全历史快照，其他设备修改可能影响后页；单次多步读取用RepeatableRead。
- 默认明细含组号及实际类型对应的业务字段，见下节；元数据开启才有entryId、组id/completedAt；保留真实setNumber，不按数组下标重建。
- training_plan默认返回dayTypes（id/name/kind/isActive/planRef/updatedAt）、plans（ref/plan/notes）、days及nextTypeCursor。planRef仅本响应有效，每页引用可在本页字典解析；目录续页可includeSchedule=false省略days。
- `includePlanText=false`时，数据库不读取正文/备注，响应省略plans及目录/日期的planRef。dayTypes仍含id/name/kind/isActive/updatedAt；days逐日返回date/status，已安排另有dayTypeId（可null）/name/kind，未安排不省略。目录分页、停用/孤立日期快照、半开区间与256KiB上限不变。
- 轻量目录的updatedAt只表示当前日类型版本，可判断先前读取的说明是否需重读；它不表示某个冻结日期的正文版本，也不是跨调用快照。需要正文时另用默认完整查询。
- 按日默认只含安排身份/名称/kind；includePlan才取正文/备注。列表includeDayTypes仅查本页去重日期简要安排，不读长文本。
- `unassigned`不等于休息；停用或dayTypeId=null的保存快照仍可已安排。`scheduleSemantics=currentSavedSnapshot`不是训练时不可变版本；旧版曾覆盖历史文本，当前今天/过去冻结。
- 训练按请求时区的开始日，`source=syncedCloud`；时间戳为UTC ISO原值。容量、自重、独立极值和未结束训练口径见[动作与统计](exercises-and-statistics.md#日期与计算口径)。

### 长范围排期核验

先读取一次完整日类型说明；保存前、后各用轻量模式读取全范围逐日比较，不用规则存在或assignedDays代替核验。8周可一次查询56天，不再拆成31+25天；循环保存首尾包含，读取toDate须为最后日期的次日。

```json
{
  "fromDate": "2026-10-12",
  "toDate": "2026-12-07",
  "timeZone": "Asia/Shanghai",
  "includePlanText": false
}
```

该例读取10月12日至12月6日，共56天。默认正文模式仍最多31天；两种模式均不截断超限结果。目录超过一页时继续按nextTypeCursor读取，不把单页目录当完整目录；days已独立包含全范围安排身份，不依赖目录分页。

## 实际记录扩展

计时/有氧始于0.2.36，负荷/用途快照与新统计口径已随0.2.38客户端、API及唯一新增迁移配套发布；当时为11工具、9读2写；0.2.42新增组间歇写入后为12工具、9读3写，训练仍只读，排期接口不变。已有MCP客户端刷新工具发现以读取扩展outputSchema；不需重置Token。

- `get_workout`/`get_day_training`明细每条set带`recordType`和当次loadType/trainingPurpose/weightConvention/resistanceNote快照及实际字段，不藏在includeSetMetadata后：次数型weight/reps；计时durationSeconds及可空weight；有氧cardioType/durationSeconds/distanceMeters、RPE/均心率/notes、实际rounds/workSeconds/recoverySeconds、跳绳count/楼层floors。非适用或未知为null，不将历史reps解释为秒。组角色setRole为warmup/work/null。旧质量字段仍保留在数据契约，App0.2.37起不再提供其录入/展示，不改Token或工具权限。
- 0.2.38目录扩展：`list_exercises`公开recordMode/cardioType及equipment/muscleTags/aliases/loadType/trainingPurpose/weightConvention，query共用精确名称/别名/肌肉搜索；只指导新输入，不重解释完成记录。`list_workouts`各动作/训练摘要增加durationSeconds、cardioCount、workSets；durationSeconds是实际记录秒数合计，不是训练起止跨度。
- 0.2.38统计口径：setCount及activity的次数/静态/角色计数只含trainingPurpose=resistance；柔韧mobilitySeconds、平衡balanceSeconds、unknownPurposeCount单列。所有实际记录仍参与训练ID/日期去重。公斤容量仅抗阻次数中external/added的已知kg×次数，含热身/未标记；不计体重、助力、弹力带、未知负荷、计时/心肺，不自动乘双侧。volumeDefinition已同步说明，不能将助力配重增加解释为普通加重。
- `get_exercise_progress`保留独立极值、增加实际秒数/工作组，cardioDistances按实际项目分列。纯计时/有氧没有次数极值时为null；多个项目距离不无说明合计。`get_exercise_records`仅查询抗阻用途的外部/附加次数型重量来源；自重、助力、弹力带与未知不返回重量PR，不创造计时/有氧公斤PR。
- 每明细页2000条目/2000实际记录、完整封装256KiB上限不变；新字段可能更早触限，明确报错、不截断。开始日/UTC时间戳、分页及只读快照规则不变。新增输出字段已进入公开outputSchema，文本JSON与structuredContent保持相同。

例如跑步返回cardioType=running、durationSeconds=4500、distanceMeters=9500；分析全程含恢复平均配速约7分54秒/公里。间歇rounds=4、workSeconds=60、recoverySeconds=120表示**实际完成**4轮完整工作/恢复段，不是计划轮数。完整数据与统计语义见[训练](training.md#计时有氧与组质量)、[动作与统计](exercises-and-statistics.md#计时有氧与质量统计)。

## 写入工具

0.2.43新增的目录补充不改变工具数量或训练写权限。`timed`包括原地保持与计时搬运，`activity.staticSeconds`沿用原字段名，表示抗阻计时秒数，不应声称全部为静态；搬运目前无距离、步数或配速，不推算公斤容量。新增动作默认与当前线上发布事实分开，见[目录](exercise-classification.md#功能性与活动度补充0243)。

### `jianlian_update_rest_settings`

先用`jianlian_list_exercises`读取个人`defaultRestSeconds`、可见动作ID及`restSeconds`。只查默认值可用`limit=1`，动作需确认真实ID。已有私人Token不用重置；刷新工具发现即可使用。

必填新UUID`operationId`和首次ISO`createdAt`，以下至少一项：

- `defaultRestSeconds`：10–600整数秒，省略不改，不能null。
- `exercises`：1–50个互不重复的`{exerciseId,restSeconds}`；仅可见系统动作或本人的未删除私人动作。秒数同样10–600整数，null仅清除指定动作的覆盖，使其跟随默认。省略不改变任何覆盖。

```json
{
  "operationId": "00000000-0000-4000-8000-000000000002",
  "createdAt": "2026-10-26T12:00:00.000Z",
  "defaultRestSeconds": 120,
  "exercises": [
    { "exerciseId": 12, "restSeconds": 180 },
    { "exerciseId": 13, "restSeconds": null }
  ]
}
```

ID/时间均示意，必须替换。默认和全部覆盖原子提交，任一非法/越权/配额错误整批回滚。只写本人`User.defaultRestSeconds/ExerciseSetting`，不修改共享系统动作、训练或正在运行的倒计时，也不重启休息。

成功`{operationId,defaultRestSeconds,exercises:[{exerciseId,restSeconds,effectiveRestSeconds}]}`，exercises仅列本次指定动作，默认值和effective均为该次提交时的值。回执不是当前状态：同ID/时间/参数重试返回原快照、不覆盖后来App/MCP设置；异内容冲突。先查旧回执，缺回执且首次时间超过6天或未来10分钟拒绝。未知结果保留原请求重试，不换ID/时间，成功后用list_exercises回读现态。

仅云端设置可见；手机本机待补发设置不会被删除或改写，之后补发仍可覆盖云端。已打开客户端可能保留读缓存/当前登录默认值，重开页面或重新登录同步后确认；不承诺服务器主动改手机当前计时。

### `jianlian_update_day_type_text`

必填`dayTypeId,expectedUpdatedAt`，plan（最多4000）/notes（最多2000）至少一个。先用training_plan取真实ID、updatedAt及计划字典；省略字段保持当前值，空字符串清空，不接受null、名称、颜色、kind、isActive或userId。

```json
{
  "dayTypeId": 12,
  "expectedUpdatedAt": "2026-10-15T03:00:00.000Z",
  "plan": "1. 热身\n逐步增加重量。\n\n2. 正式训练\n按商定顺序记录组数、次数和休息。",
  "notes": "记录身体状态，疼痛时停止动作。"
}
```

ID/时间仅示意，必须替换为实际读取值。成功返回dayTypeId/name/changed/updatedAt，不回显长正文。目标已满足重试changed=false；版本冲突必须重读后决定，不盲目替换expectedUpdatedAt。未知失败先读取确认。只对本人同类型UTC+8未来日期对齐文本，今天/过去及训练数据不改；停用类型可改文本但不启用。

### `jianlian_set_schedule`

必填新UUID`operationId`、首次ISO`createdAt`和`input`；先get_cycle_plans取服务器时间/可编辑日，再training_plan查启用类型ID。三种input：

| action | 参数 |
| --- | --- |
| `setDay` | date、dayTypeId；null明确清空 |
| `saveCycle` | 完整plan；新建省略planId，修改必须传planId |
| `deleteCycle` | planId |

```json
{
  "operationId": "00000000-0000-4000-8000-000000000001",
  "createdAt": "2026-10-15T03:00:00.000Z",
  "input": {
    "action": "saveCycle",
    "plan": {
      "name": "推拉腿循环",
      "startDate": "2026-10-16",
      "endDate": "2026-11-12",
      "dayTypeIds": [12, 13, 14, 15]
    }
  }
}
```

UUID、日期、ID、时间均为示意，不直接重用。首尾包含、最多366天、1–31项重复循环及覆盖/删除规则见[排期指南](planning.md)。

#### 成功返回契约

工具公开outputSchema；不新增action或重复范围字段，原回执结构保持：

| 操作 | 成功structuredContent |
| --- | --- |
| setDay，dayTypeId非null | `{schedule}`；schedule含id/date/dayTypeId/typeName/kind/color/plan/notes/createdAt/updatedAt，为本次保存的单日快照 |
| setDay，dayTypeId=null | `{date,cleared:true}`；成功清空不表示此前一定存在安排 |
| saveCycle | `{serverTime,today,editableFrom,timeZone,plan,assignedDays,clearedDays}`；plan含id/name/startDate/endDate/dayTypeIds/updatedAt |
| deleteCycle | `{serverTime,today,editableFrom,timeZone,clearedDays}` |

- 循环回执日期上下文来自取得用户锁后的服务器时间，timeZone固定Asia/Shanghai。saveCycle实际写入`max(plan.startDate,editableFrom)`至plan.endDate，首尾包含，周期相位仍按plan.startDate。
- `assignedDays`为本次批量写入的可编辑日期数量：覆盖已有日期、内容未变化也计入；**不是新增日期数，也不是内容变化数**。仅在保存前确认这些日期全部未安排时，才可据此称为新增。
- `clearedDays`为本次实际删除、仍属于本计划的未来安排数。保存时只计新范围外，删除时计全部仍拥有的未来安排；后来被其他来源覆盖的日期不计，不复活旧值。重复删除可返回0。
- 例如2026-10-12开始循环，服务器今天2026-10-15，则只写10-16起；10-16仍是从原开始日计数的第5天，不从第1项重启。

网络未知结果重试必须沿用**相同ID、首次时间和原参数**；不同参数409。先查旧回执；缺少回执且超过6天或未来超过10分钟拒绝。**成功回执描述该次操作，不代表当前日历**；重试返回原上下文、规则及计数，即使后来已被覆盖或删除也不更新。实际现态仍须用轻量日期查询逐日回读；重新读取并明确发起新安排才生成新ID，不借换时间盲目重放。

## 错误与实现边界

- 参数由SDK/schema校验；业务失败`isError=true`，可操作错误不回显SQL、内部路径或Token。
- 每明细页最多2000个动作条目和2000组（空条目也计入）；超限或封装结果超过256KiB明确报错，不截断。先减limit/范围，单次训练仍超限需维护者或在App相应上限内导出。
- 全部工具均有outputSchema，training_plan明确完整/轻量两种结构，排期明确各操作的回执结构；成功文本JSON与structuredContent相同。写工具注解为非只读、可覆盖、幂等；注解不是权限，真实限制由白名单、归属、用户锁及锁内Token复核执行。
- 带query的动作目录检索为保持与App的空格/别名/肌肉规则一致，单次读可见目录元数据后本机匹配再按ID分页（不是逐项请求）；无query继续数据库limit。当前目录规模适用，不称大规模恒定成本。
- 摘要/汇总优先数据库批量处理，明细有界读取，无服务间HTTP转发或手机轮询。Token鉴权另有索引查询，Prisma调用不一定等于一条SQL；本机样本时延不外推生产。
- 入口：`apps/api/src/modules/mcp/{routes,token,tools,schemas,queries,plans,writes,rest-settings}.ts`，客户端配置：`apps/web/src/lib/mcp-access.ts`。SDK工具schema是参数细节的实现依据。

配置生成和回环官方Client/mock验证不等于用户实际客户端验收；本地隔离测试不修改正式Token、训练或排期，不连接生产。

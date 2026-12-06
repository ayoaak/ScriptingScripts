# 战地战绩查询 · Battlefield Intel

版本 0.5.3。保留 Figma 蓝白卡片风格，修正详情导航叠层、重复关闭按钮和宿主页面露出。已使用连接 iPhone 的原生类型检查，并通过合成数据逐页原生截图检查；具体范围及限制见仓库当前验收记录。

当前提供首页、玩家档案、完整对局详情，以及基础装备列表/详情、我的收藏和历史。BF1/BFV 分别查询 GameTools 与 2788；首页 PC 在线统计来自 GameTools。底部仅首页和我的。武器、载具和对局已接入底部摘要卡、完整详情与返回；小屏和大字体使用可滚动完整详情。已补齐完整核心战绩、狗牌/武器/勋章汇总进度、列表搜索/分类/排序/分页及资料页面；没有逐项任务数据时明确显示暂未提供。

## 文件

- `index.tsx`、`runtime.ts`：Scripting 入口和原生 fetch/Storage 适配。
- `core/domain.ts`、`client.ts`、`session.ts`、`presentation.ts`、`detail.ts`、`browse.ts`：两来源模型、请求、会话与展示计算。
- `ui/app.tsx`、`details.tsx`、`components.tsx`、`hooks.ts`、`theme.ts`、`sheets.tsx`、`detail-grid.tsx`、`profile-pages.tsx`：原生页面、导航与共享样式。

[当前验收状态](../docs/bf1-validation.md) · [第八步检查说明](../docs/bf1-stage8.md)。网页审阅结果不替代原生验收。

## 导入与覆盖

本地重新打包的 `Battlefield1Stats.scripting` 为 ZIP 格式，导入 Scripting 时选择覆盖同名“战地战绩查询”。若建立另一个脚本，其私有存储不保证能访问旧脚本数据。

新版读取 `battlefield.intel.v2`；若尚无新版数据，则迁移旧 `bf1.players.v1` 中的收藏和历史，不删除旧键。旧版缓存结构不迁入新版，需要重新查询。迁移和跨进程持久化需真机验收。

首次进入首页不自动查询示例玩家；会请求当前游戏的 PC 在线人数。查询成功后按玩家、游戏、平台分别保存数据，保留最多 50 个缓存、50 个收藏和 20 条历史。来源取得时间不代表游戏数据实际更新时间。

## 本地开发

```sh
npm ci
npm test
node tools/verify-recorded.cjs
npm run package:bf1
```

常规行为测试使用合成数据；真实响应回放和网页预览需要本地 API 捕获。未提供捕获时，相应行为测试会明确跳过。原始捕获不随源码和安装包发布。界面审阅工具和采集工具保留在本地，不随本次公开版本上传。

## 数据与运行边界

原生运行会向 api.gametools.network / stats.2788.pro 发送查询玩家名及游戏选择，不要求 EA 密码、Cookie 或 API Key，不生成站点追踪 UUID。收藏、历史和缓存仅保存在脚本私有 Storage。

接口按账号及游戏存在覆盖差异；一个来源缺失时仍显示其他可用数据。部分重试仅请求失败来源，确认身份后保留另一来源的旧快照及原获取时间。来源限流截止时间单独保存到 `battlefield.intel.cooldowns.v1`，存储不可用时使用会话内冷却。不同来源的时长与助攻可能不同，不能跨源拼接计算。没有字段时显示未知，不推断未解锁、不把空反作弊记录当无违规。

目标为支持本次所用 TabView、环境字号、导航和布局 API 的 Scripting。系统材质由原生导航容器管理；没有在内容卡片上加自定义玻璃。已完成连接版本的完整类型检查与 iPhone 页面截图检查。真实网络/Storage、键盘和 VoiceOver 的完整设备端操作仍待验收。GitHub 版本以仓库当前 main 分支为准；真机验收状态见上方清单。

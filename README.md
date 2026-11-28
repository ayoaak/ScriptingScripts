# Rex · Telegram 频道模块

本仓库的 **`Rex` 分支专门维护 Rex 模块及配套目录服务**。默认将 `lihaibili` 的完整可访问历史整理为 UP 主系列，并从 `lihaiCloud` 与 B站补充分集封面。

> 当前版本：**0.3.0 / 分集整理版**。已整理 514 个源视频、513 个展示分集、41 位 UP 主系列，保留全部源 ID。缺封面暂时留空；版本入口仍需 Rex 真机验收。已在 Ubuntu 24.04 ARM64 VPS 完成部署及外部 HTTPS / Range 验证。

**已有 Docker 的 VPS（包括 Ubuntu / 甲骨文）：[GitHub 中转部署](docs/GITHUB_RELAY.md)**，可复用现有反向代理。

**Debian 12 / Altare 用户：[一键安装与环境部署](docs/DEBIAN12.md)**（无需 Docker，兼容 Sandbox）。

第三步的分集、版本、字幕及待核对规则见 [整理说明](docs/ORGANIZATION.md)；关闭电脑后使用的部署流程见 [VPS 部署](docs/VPS.md)。

## 一键添加到 Rex

[![添加到 Rex](https://img.shields.io/badge/Rex-%E4%B8%80%E9%94%AE%E6%B7%BB%E5%8A%A0-276749)](https://rexnow.tv/widget?url=https%3A%2F%2Fraw.githubusercontent.com%2Fayoaak%2FScriptingScripts%2FRex%2Frex-telegram-probe.js)

**[点击一键添加 LIHAI · UP 主系列模块](https://rexnow.tv/widget?url=https%3A%2F%2Fraw.githubusercontent.com%2Fayoaak%2FScriptingScripts%2FRex%2Frex-telegram-probe.js)**

请在安装了 Rex 的设备上打开链接。如浏览器未自动唤起，点击官方页面的「在 Rex 中打开」。此链接只负责添加模块，不会替你登录 Telegram、启动电脑服务或填入私人令牌。

手动添加时，在 Rex 的模块管理中添加下面的脚本直链（不要使用 GitHub 的 `blob` 页面）：

```text
https://raw.githubusercontent.com/ayoaak/ScriptingScripts/Rex/rex-telegram-probe.js
```

官方链接入口为 `https://rexnow.tv/widget?url=<编码后的脚本直链>`；也可在支持自定义协议的环境中使用 `rex://widget?url=...`。本文的一键链接尚需 Rex 真机确认，手动直链是备用方式。

## 使用前准备

| 项目 | 要求 |
| --- | --- |
| 运行服务的电脑 | Python 3.9+；本项目实际验证环境为 macOS、Python 3.9 |
| 原生弹窗 | macOS，安装 Xcode 或 Command Line Tools，能运行 `swiftc` |
| Telegram | 已登录的手机客户端，能够访问目标频道 |
| API 配置 | 在 [my.telegram.org](https://my.telegram.org) 的 API development tools 获取自己的 API ID / API Hash |
| 网络 | 电脑能够访问 Telegram；必要时配置 SOCKS4/5 代理 |
| Rex 设备 | 与电脑在同一可信局域网，或自行配置可达的受控服务地址 |

扫码登录也需要 API ID / API Hash。手机号验证码、两步验证密码与 API Hash 不要发到聊天、Issue 或公开仓库中。

## 快速开始

### 1. 下载这个分支

```bash
git clone --branch Rex --single-branch https://github.com/ayoaak/ScriptingScripts.git rex-telegram
cd rex-telegram
```

也可以切换到 GitHub 的 `Rex` 分支后下载 ZIP 并解压。双击的是解压后的文件，不是在 GitHub 网页中点击源码。

### 2. 启动本机服务

macOS 推荐双击 **`start-qr-probe.command`**：首次自动创建虚拟环境、安装依赖并编译本机弹窗，随后进入扫码登录。

也可在终端运行：

```bash
bash scripts/run-local.sh qr
```

输入 API ID、API Hash 和可选的 SOCKS 代理后，用手机 Telegram 打开 **设置 → 设备 → 连接桌面设备**，扫描本机弹窗中的二维码并确认。若启用两步验证，继续在本机弹窗中输入密码。二维码按服务器有效期刷新，不要保存或转发二维码。

已登录的本机会话会复用。首次启动会分页读取两个频道的全部可访问历史并核对作者资料；进度即时写入 SQLite，可中断后恢复。完成后显示「验证服务已启动」，保持程序运行，电脑不要休眠。后续启动及运行中每 15 分钟补齐新增消息并刷新最近 100 条编辑。

其他启动入口：

| 文件 | 用途 |
| --- | --- |
| `install.command` | 只安装 Python 依赖 |
| `start-qr-probe.command` | macOS 扫码登录，推荐 |
| `start-dialog-probe.command` | macOS 手机号 / 验证码弹窗登录 |
| `start-probe.command` | 终端输入手机号 / 验证码 |

首次双击失败时，可在项目目录运行 `bash scripts/run-local.sh qr`；不要关闭系统安全防护。缺少编译器时，先执行 `xcode-select --install` 并完成系统安装流程。

### 3. 配置 Rex 模块

通过上方按钮添加模块后，在模块设置填写：

| 参数 | 填写方式 |
| --- | --- |
| `baseUrl` / 验证服务地址 | `http://电脑的局域网IP:8766`，例如 `http://192.168.1.20:8766` |
| `accessToken` / 本机访问令牌 | 复制本机 `.local/rex-settings.json` 中的 `accessToken` 值 |

`rex-settings.json` 中的 `baseUrl` 默认是占位地址，须替换为电脑的实际局域网 IP。手机上的 `127.0.0.1` 指向手机自身，不能用来访问电脑。默认端口为 `8766`。

本机查看令牌：在 Finder 用「前往文件夹」打开项目目录下的 `.local/`，查看 `rex-settings.json`。不要分享此文件，也不要截图包含令牌的页面。

### 4. 验证播放

打开模块中的「UP 主系列」或「最近更新」，依次验证：

1. 早期视频和最新视频都能开始播放。
2. 拖动到第 10 分钟或其他中间位置后能够继续播放。
3. 暂停、继续、退出后重新进入的表现符合预期；进度恢复由 Rex 客户端决定。
4. 如失败，记录客户端版本、样本消息 ID、错误提示，反馈时隐藏令牌。

## 当前功能与验证范围

| 能力 | 当前状态 |
| --- | --- |
| 完整历史数据库 | 双频道分页到可访问起点，原始消息、实体链接、媒体属性、回复和分组关系入 SQLite |
| 断点恢复 | 每页消息与游标同事务提交；失败保留进度，不靠 ID 连续性判断漏采 |
| UP 主系列 | 置顶消息 16 索引，41 位；`B站付费` / `B站下架` 为属性 |
| 系列封面 / 参演人员 | B站真实头像，缓存为方形；参演人员采用已核实的 B站名称和同一头像 |
| 分集封面 | 优先 `lihaiCloud` 实际横图；缺失时可运行 B站搜索补全 |
| B站补全校验 | 作者 UID、标题及分集标记、时长联合判断；近似时长不足以单独确认 |
| 浏览 | UP 主目录、完整选集、最近更新、全库标题 / 作者搜索，每页 30 项 |
| 播放 | HTTP HEAD、Range、206；视频按需读取，不全量落盘 |
| 真机 | 用户已确认原样本中 3 条播放成功；新版系列和图片布局待复核 |
| 持续维护 | 启动时增量补齐与近期编辑刷新；尚无常驻自动同步和完整删除对账 |

本次全量快照（2026-11-28）：视频频道 562 条消息、514 个视频；封面频道 354 条消息。41 位作者头像均已核实；1 个视频没有可归属的 UP 主标签，保留为未归类。`lihaiCloud` 已明确匹配 85 张分集横图，本轮 B站补全 28 集，总计 113 集有已核验封面，401 集仍缺；状态快照见 [覆盖记录](docs/coverage-snapshot.json)，实时数量见 `/api/sync/status`。

### 补齐 B站分集封面

完成全历史入库后执行：

```bash
.venv/bin/python -u -B bili_artwork.py
```

可与本机服务同时运行，已确认封面会即时生效。按作者、标题与时长验证，保存 BV 号、UID、时长差与候选证据，图片缓存到 `.local/artwork/bilibili/`。原频道封面始终优先。

```bash
# 只检查最多 10 条
.venv/bin/python -u -B bili_artwork.py --limit 10
# 对未确认记录重新检查（仍复用查询缓存）
.venv/bin/python -u -B bili_artwork.py --retry
# 跨查询复核已有候选，不新增搜索请求
.venv/bin/python -u -B bili_artwork.py --cached-candidates
```

正常 API 请求间隔不低于 2 秒；遇到访问限制保存进度并停止，不轮换网络、不自动处理验证码。没有公开候选、原作已删除、公开预览时长不符或候选有歧义时保留空封面。检查详情见 [封面与匹配规则](docs/CATALOG.md)。

## 工作方式

```text
Telegram 用户会话 → 双频道原始消息 → SQLite → UP 主系列 / 搜索 / 最近更新
                                         ↑                  ↓
                      B站作者资料与封面补全            Rex 模块与媒体流
```

模块本身不包含 Telegram 账号，不在 Rex 内运行 MTProto 客户端。服务端按需分段读取媒体，不预先下载完整视频；流量仍经过运行服务的电脑。

API 与媒体请求均需本机访问令牌。列表返回 `频道ID:消息ID` 作为稳定身份，详情和播放地址附带本机访问令牌，因此不要传播返回的媒体链接。

## 目录

```text
rex-telegram-probe.js          Rex 可导入脚本
telegram_probe.py             登录、HTTP 服务、媒体网关
catalog.py                    全历史入库、作者归集、原频道封面匹配
bili_artwork.py               B站分集封面补全
creator-profiles.json          已核实的公开作者 UID 与名称
local-dialog.swift            macOS 本机输入 / 扫码窗口
dialog-Info.plist             本机窗口应用信息
scripts/                      安装与启动脚本
requirements.txt              依赖兼容范围
requirements.lock.txt         本次验证使用的精确依赖版本
test_*.py / test_widget.cjs    数据库、匹配、HTTP、登录和 Rex 路由测试
docs/                         安装、架构、排错、验证与开发文档
.local/                       本机私有配置、会话、数据库、图片、报告、编译产物（不提交）
.venv/                        本机 Python 环境（不提交）
```

## 文档

- [完整安装与命令行参数](docs/SETUP.md)
- [架构与后续实施计划](docs/ARCHITECTURE.md)
- [数据库、封面与匹配规则](docs/CATALOG.md)
- [常见故障与处理](docs/TROUBLESHOOTING.md)
- [第一阶段验证记录](docs/VALIDATION.md)
- [Rex 模块开发参考](docs/REX_MODULE_DEVELOPMENT.md)
- [更新记录](CHANGELOG.md)

## 本机数据与停止运行

API 配置保存在 `.local/config.json`；登录会话保存在 `.local/telegram.session`。该会话可代表账号访问 Telegram，应像密码一样保管。目录权限为 700，配置文件为 600，已通过 `.gitignore` 排除。

终端启动时按 `Ctrl+C` 停止；由其他方式启动时结束对应 Python 进程。停止本机程序不等于撤销 Telegram 设备授权；撤销需在 Telegram「设置 → 设备」中结束对应会话。备份整个私有目录可能同时包含账号授权，不要将其同步到公开位置。

当前启动器监听 `0.0.0.0:8766`，用于可信局域网测试，并要求访问令牌。不要直接映射公网；脱离本机运行请按照 [VPS 部署](docs/VPS.md) 迁移到服务器并完成外网验收。仅本机测试可用 `--host 127.0.0.1`。

## 开发检查

```bash
bash scripts/setup.sh
.venv/bin/python -B -m unittest test_probe test_catalog test_bili_artwork -v
node test_widget.cjs
node --check rex-telegram-probe.js
```

HTTP 测试会在回环地址启动临时服务，使用模拟媒体，不连接 Telegram、不请求验证码。网络读取、账号登录、Rex 真机播放需要单独验收。

## 分支说明与参考

本次将 `Rex` 分支原有的 Scripting 脚本、旧文档和构建工具移出当前版本，未重写 Git 历史；原始快照仍可从提交 [`028a372`](https://github.com/ayoaak/ScriptingScripts/tree/028a372328cf056f5268964cef7d9cc7487951fa) 查看。其他分支未修改。

参考：[Rex 模块文档](https://modules.rexnow.app/guide/)、[Rex 工具库](https://github.com/baranwang/rex-widget-libs)、[Telegram API](https://core.telegram.org/api)、[Telethon 文档](https://docs.telethon.dev/)、[RSSHub 媒体接口](https://github.com/DIYgod/RSSHub/blob/master/lib/routes/telegram/channel-media.ts)。请仅处理自己有权访问和使用的内容。

# 安装与运行

## 获取代码与环境

```bash
git clone --branch Rex --single-branch https://github.com/ayoaak/ScriptingScripts.git rex-telegram
cd rex-telegram
bash scripts/setup.sh
```

也可下载 `Rex` 分支 ZIP 并解压。项目根目录就是分支根目录，不需要再建一个 Rex 子目录。

需要 Python 3.9+；安装过程在项目内建立 `.venv/`，从 PyPI 安装 `requirements.lock.txt` 中的版本，不需要 `sudo pip`。macOS 原生弹窗还需要 `swiftc`，缺少时运行 `xcode-select --install` 并完成系统提示。

## 申请 API 配置

打开 [my.telegram.org](https://my.telegram.org)，登录后进入 API development tools 创建应用，填写应用名称、英文短名，平台可选 Desktop，获取自己的 `api_id` 和 `api_hash`。

API 配置与验证码不是同一种信息。扫码登录同样需要 API 配置；申请网站自身的登录问题需在 Telegram 官方页面处理。

## 登录方式

### macOS 扫码（推荐）

双击 `start-qr-probe.command`，或运行：

```bash
bash scripts/run-local.sh qr
```

首次依次输入 API ID、API Hash（隐藏显示）、可选 SOCKS 代理。随后在手机 Telegram「设置 → 设备 → 连接桌面设备」扫描本机弹窗中的二维码，确认登录；如需两步验证，再在弹窗输入密码。

扫码模式不要求手机号和验证码。二维码按服务器有效期刷新，成功登录后不必再扫描。API 信息和用户会话仅保存在本机，后续启动复用。

### macOS 验证码弹窗

```bash
bash scripts/run-local.sh dialogs
```

手机号明文输入，包含 `+国家代码`；验证码和两步验证密码隐藏输入。工具显示 Telegram 返回的发送方式，但不能确认送达。客户端也收不到时取消并改用扫码，不要连续启动多个实例。

### 终端输入

```bash
bash scripts/run-local.sh cli
```

Linux 可使用此入口，但目前只完成 macOS 实测。Windows 可自行创建 Python 虚拟环境、安装依赖并运行 `python telegram_probe.py --serve --host 0.0.0.0`；`.command` 和 Swift 弹窗不适用，Windows 未实测。

## 代理

示例：`socks5://127.0.0.1:7890`。端口必须确实提供 SOCKS 服务，不同软件配置不同。MTProto 不会自动使用系统 HTTP 代理。

停止程序后可编辑 `.local/config.json` 的 `proxy`，空字符串表示直连。不要公开包含代理密码的地址，不要删除已成功登录的 session 来反复重试。

## 运行结果

登录完成后工具只读置顶帖、索引候选、新旧消息和视频样本，不发送消息或自动加入频道。

| 本机文件 | 用途 |
| --- | --- |
| `.local/config.json` | API 配置、代理、本机访问令牌 |
| `.local/telegram.session` | Telegram 用户会话 |
| `.local/probe-report.json` | 置顶、索引候选、消息、视频样本 |
| `.local/rex-settings.json` | Rex 地址占位项与访问令牌 |
| `.local/RexTelegramDialog.app/` | 本机编译的辅助弹窗 |
| `.local/telegram-login.png` | 扫码期间临时图片，结束时移除 |

历史开发检查生成的 `verified-index.json`、`playback-checks.json`、`media-probe-checks.json`、`decode-checks.json`、`phase1-verification.json` 是本机检查记录，普通启动不会自动生成这些附加文件。

报告 `history_complete` 始终为 `false`，当前未进行全量同步。`creator_list_verified` 默认也为 `false`，候选标签需核对原文，不能把广告标签当成作者。

## Rex 添加与配置

[一键添加模块](https://rexnow.tv/widget?url=https%3A%2F%2Fraw.githubusercontent.com%2Fayoaak%2FScriptingScripts%2FRex%2Frex-telegram-probe.js)

不能自动唤起时，在 Rex 模块管理中添加：

```text
https://raw.githubusercontent.com/ayoaak/ScriptingScripts/Rex/rex-telegram-probe.js
```

配置 `baseUrl` 为 `http://电脑局域网IP:8766`，例如 `http://192.168.1.20:8766`，不带 `/api`。`accessToken` 取自本机 `.local/rex-settings.json`，不能拿 API Hash 代替。

`rex-settings.json` 的 `baseUrl` 默认是占位地址，必须替换为实际 IP。手机上的 `localhost` 指向手机，不能用来访问电脑。macOS 可从网络设置查看 IP，也可运行 `ipconfig getifaddr en0`；网卡不同结果可能为空，以网络设置为准。

Finder 中可用「前往文件夹」打开项目的 `.local/` 查看配置；不要分享配置或截图含令牌的页面。手机、电脑必须互通；明文 HTTP 仅限可信局域网。若客户端要求 HTTPS，请配置 HTTPS 再验证，不关闭系统网络保护。

## 参数与其他用法

```bash
.venv/bin/python -B telegram_probe.py --help
```

| 参数 | 默认值 / 用途 |
| --- | --- |
| `--channel` | `lihaibili`，目标频道用户名 |
| `--serve` | 采集后启动 HTTP 服务，不传则采集后退出 |
| `--host` | Python 入口默认 `127.0.0.1`；启动器使用 `0.0.0.0` |
| `--port` | `8766` |
| `--dialogs` | macOS 原生窗口 |
| `--qr` | 扫码授权，需二维码依赖和辅助应用，推荐配合 `--dialogs` |

首次使用启动器完成登录后，可以只采集样本：

```bash
.venv/bin/python -B telegram_probe.py
```

只允许电脑自身访问：

```bash
.venv/bin/python -B telegram_probe.py --serve --host 127.0.0.1
```

## 更新与停止

先停止旧服务，再运行：

```bash
git pull --ff-only origin Rex
bash scripts/setup.sh
```

重新启动，在 Rex 中更新同一模块 URL。模块 ID 为 `com.ayoaak.rex.telegram-probe`；早期未发布本地版曾使用 `local.rex.telegram-probe`，如出现重复，确认新配置可用后移除旧条目。

更新保留被忽略的 `.local/`、`.venv/`；不要运行 `git clean -fdx` 清理运行目录，它会删除账号会话。

终端启动时按 Ctrl+C 停止，其他方式启动时结束对应 Python 进程。停止程序不撤销 Telegram 授权；撤销需在手机「设置 → 设备」中结束对应会话。

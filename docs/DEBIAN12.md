# Debian 12 / Altare 一键安装

适用于普通 Debian 12 和 Altare Debian 12 Sandbox。自动安装 Python 3、venv、pip、Git、curl、CA 证书和 Supervisor，按锁定文件安装全部 Python 依赖，不需要 Docker。已有 systemd 的机器安装开机服务；没有 systemd 的 Sandbox 启动独立 Supervisor 管理服务。

## 1. 在 Altare 准备访问地址

打开服务器的 **Network**，给 Rex 添加一个额外服务端口（不能使用 SSH 的 25276）。在 **Domains** 给该端口配置 **HTTPS** 地址，例如 `https://你的名称.go.altare.global`。端口和域名以控制台实际分配为准。Rex 监听 `0.0.0.0` 和该端口，TLS 由 Altare 提供。

Altare Sandbox 的主端口用于 SSH；该环境没有 systemd，也不支持 Docker。参考 [官方 Sandbox 说明](https://docs.altare.gg/sandboxes) 与 [端口和 HTTPS 域名](https://docs.altare.gg/platform/connecting)。

## 2. 迁移本机已有授权与完整目录

迁移包包含 Telegram 账号授权、API 配置、访问令牌、完整历史数据库和已缓存图片，不包含全部视频。不要上传到 GitHub、公开网盘或聊天。

先停止本机 Python 服务，再在本机仓库目录执行：

```bash
.venv/bin/python scripts/transfer.py export \
  --data .local \
  --archive .local/rex-transfer.tar.gz
```

工具使用进程锁阻止在服务运行时导出，使用 SQLite backup 生成完整副本，权限设为 600。不要在 VPS 启动后继续启动使用同一会话的本机服务。

通过 Termius SFTP 或 scp 上传迁移包到服务器 `/root/rex-transfer.tar.gz`：

```bash
scp -P 25276 .local/rex-transfer.tar.gz root@id-jkt01.altare.global:/root/rex-transfer.tar.gz
```

如果 scp 在本机也握手失败，可以使用 Altare 文件管理器或你已经可用的 SFTP 客户端上传。不要公开迁移包。

## 3. 在 Debian 12 运行安装器

在服务器终端以 root 执行。将下面两个示例值替换成 Altare 给 Rex 分配的额外端口和 HTTPS 地址：

```bash
curl -fsSL https://raw.githubusercontent.com/ayoaak/ScriptingScripts/Rex/scripts/install-debian.sh -o /root/install-rex.sh
bash /root/install-rex.sh \
  --import /root/rex-transfer.tar.gz \
  --port 你的额外服务端口 \
  --public-url https://你的名称.go.altare.global
```

普通 Debian 用户可用 sudo 执行安装器。脚本检测 Debian 12、参数和端口占用，创建专用 `rex-telegram` 用户，代码装到 `/opt/rex-telegram`，私有数据装到 `/var/lib/rex-telegram`。迁移时清空本机代理配置，保留 API 配置、授权和原令牌。VPS 需要代理时需自行调整 `/etc/rex-telegram/runtime.env`，将 `REX_PROXY` 改成服务器可用代理，然后重启服务。

已有安装可重复运行同一条安装命令更新；检测已有配置后不再次导入或覆盖会话。代码更新只做 Git fast-forward，遇到本地改动或分叉停止，不强行清理。迁移导入器拒绝覆盖非空数据目录，并检查路径穿越、链接文件和数据库完整性。

## 4. 管理与验收

```bash
rex-telegram status
rex-telegram logs
rex-telegram restart
rex-telegram stop
rex-telegram start
```

浏览器打开 `https://你的名称.go.altare.global/healthz`，应得到 `{"ready":true}`。Rex 模块的服务地址改成该 HTTPS 地址，访问令牌保持原值。用手机蜂窝网络检查系列、搜索和视频拖动，确认关闭本机电脑后仍可使用。安装器只验证服务器本地健康接口，无法代替外部 HTTPS 和 Rex 真机验收。

Sandbox 的 Supervisor 能在 SSH 退出后继续运行，并在 Python 异常退出后重启。**整个 Sandbox 被停止或重启后，仍需执行 `rex-telegram start`**；如果平台支持启动命令，可配置该命令。关闭 Settings → General 中的 Pause when idle，避免被平台按闲置规则停机。普通带 systemd 的 Debian 12 会自动启用开机启动服务。

部署成功后妥善保存一份私有离线备份，再删除服务器上传目录中的临时迁移包。本机备份和服务器数据目录都包含 Telegram 授权，按账号凭据保管。若安装失败，可查看 `rex-telegram logs`，不会自动删除已有数据库。

## 自动安装范围

| 项目 | 行为 |
| --- | --- |
| 系统依赖 | apt 安装 Python、venv、pip、Git、curl、证书、Supervisor |
| Python 环境 | 独立 venv，按 requirements.lock.txt 安装 |
| 身份 | 专用服务用户，私有目录 700、数据文件 600 |
| 常驻 | systemd 或独立 Supervisor；每 15 分钟增量同步 |
| HTTPS | 使用已在 Altare 配置的 HTTPS 域名，不在 Sandbox 内运行 Caddy |
| Telegram 登录 | 只导入现有授权；不在后台等待验证码 |
| 访问令牌 | 保持迁移包中的原值，不打印到安装日志 |

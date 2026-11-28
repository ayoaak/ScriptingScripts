# 脱离本机运行：VPS 部署

**Altare Sandbox / Debian 12 请优先使用 [专用一键安装器](DEBIAN12.md)**。下文 Docker 方案仅适用于允许 Docker 的 VM；Altare Sandbox 不支持 Docker 或 systemd。

已在 Ubuntu 24.04 ARM64 VPS 完成部署，通过已有反向代理提供 HTTPS，并验证完整目录及真实媒体 Range 响应。已有代理的环境优先参考 [GitHub 中转部署](GITHUB_RELAY.md)；下文为独立 Caddy 部署模板。完成迁移并通过外网验收后，电脑可以关闭。Rex 模块不保存 Telegram 登录凭据；VPS 服务使用独立私有目录保存会话，按需转发视频。

## 接入前需要的信息

提供 VPS 的主机地址或本机 SSH 别名、用户名、端口，以及指向 VPS 的域名。认证优先使用已经配置好的本机 SSH 密钥，私钥和密码不要贴到聊天里。没有域名时，可另行配置私有 VPN；此部署模板使用域名和 HTTPS。

服务器需能连接 Telegram，安装 Docker Engine 与 Compose 插件。机器无需 GPU，不转码、不预下载全部视频，主要占用网络和视频转发流量；内存与带宽在目标服务器实测后决定是否升级。域名 A/AAAA 必须指向实际可达地址，防火墙开放 TCP 80/443；不要向公网开放 8766。UDP 443 为可选 HTTP/3。

## 迁移顺序

1. 在 VPS 下载 `Rex` 分支代码，进入仓库。复制 `deploy/.env.example` 为 `deploy/.env`，填写 `REX_DOMAIN`（只有域名，不带协议）。
2. 停止本机 Python 服务，再复制 `.local/config.json`、`.local/telegram.session`、`.local/catalog.sqlite3` 和 `.local/artwork/` 到服务器 `deploy/data/`。数据库需要包含已提交的 WAL 数据：推荐停止后用 SQLite `backup()` 导出数据库，而不是运行时只复制主文件。备份和传输在私有目录进行，经 SSH/SCP 传输；不要提交会话到 Git。旧服务停止后再启动 VPS，避免同一授权会话跨机器并行使用。
3. Linux 上设置持久目录所有者为容器用户 UID 10001，目录权限 700，文件权限 600。配置、会话及数据库都需要可写；数据始终留在 `deploy/data/`，不会写入镜像。
4. 在仓库根目录执行下面命令。Compose 默认清空旧配置里的本机代理地址（`REX_PROXY=""`）；若 VPS 需要代理，应改成服务器可达地址。

```bash
sudo chown -R 10001:10001 deploy/data
sudo find deploy/data -type d -exec chmod 700 {} \;
sudo find deploy/data -type f -exec chmod 600 {} \;
docker compose -f deploy/compose.yaml up -d --build
```

Caddy 自动申请并续期 TLS 证书，反向代理内部 8766；应用不发布宿主机端口。容器以非 root 用户运行，镜像根目录只读，数据卷持续可写。`deploy/.env` 仅填域名，不存 Telegram 密钥。健康接口不要求令牌且仅返回连接就绪状态，其余目录、图片、字幕与媒体接口全部需要访问令牌。

## 外网验收与 Rex 切换

```bash
docker compose -f deploy/compose.yaml ps
docker compose -f deploy/compose.yaml logs --tail=50 rex
curl --fail https://你的域名/healthz
```

无令牌访问 `/api/creators` 应返回 401。在 Rex 更新模块至 0.3.0，把服务地址改为 `https://你的域名`，令牌沿用迁移的配置。不要在公网使用 HTTP。服务通过 `REX_PUBLIC_BASE_URL` 生成媒体、图片和字幕的 HTTPS 地址，避免反向代理返回内部 HTTP 主机名。

使用手机蜂窝网络打开 UP 主系列、搜索旧视频，播放新旧各一条，拖动进度，并检查消息 98 的两个版本入口。然后关闭本机服务/电脑，再测一次。重启 VPS 或重建应用容器后复测目录和播放，确认持久化生效。没有完成这些检查，不宣称已经脱离电脑。

## 同步、更新与恢复

服务启动时补齐新增消息并刷新最近 100 条；运行中每 900 秒重复执行。`--sync-interval` 可调整间隔，0 禁用。同步失败保留已提交目录并在下一周期重试，日志记录异常类型，具体频道错误可通过受保护的 `/api/sync/status` 查看。历史深处的编辑和删除尚未全量持续对账。

`--headless` 只复用已授权会话，缺少配置或授权失效即退出，不会在后台请求验证码。授权失效需在受控环境重新登录并再次迁移。容器异常退出自动重启；健康检查变为 unhealthy 不会自动重启容器，需检查 Telegram 连通性和日志。

升级：备份数据，拉取 `Rex` 分支，再运行 `docker compose -f deploy/compose.yaml up -d --build`。回退时停服务、恢复匹配版本的数据库备份和代码。备份包含完整 Telegram 账号授权，按私钥级别保管。不要运行 `down -v` 删除 Caddy 证书卷；不要删除 `deploy/data/`。

Docker 镜像构建、无授权时无交互退出、实际 VPS 的 HTTPS 与 Range、容器重启、证书签发和续期演练已验证。独立 Caddy 模板部署到另一台机器时仍需重新验收，Rex 客户端最终表现需设备确认。

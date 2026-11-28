# 经 GitHub 中转部署到已有 Docker 的服务器

适用于 Ubuntu / Debian 等具备 Docker 的 VPS，包含 ARM64 运行镜像。源码从 `Rex` 分支获取，镜像从 GitHub Release 下载；不通过 SSH 上传大型镜像或数据文件。现有反向代理使用 [compose.proxy.yaml](../deploy/compose.proxy.yaml)，服务仅发布宿主机回环端口 8766，并接入指定 Docker 代理网络，不占用 80/443。

## 公开与私有文件

公开 Release 只可包含运行镜像、校验清单、公开说明，以及经过客户端加密的临时迁移包。禁止发布 `config.json`、`telegram.session`、数据库明文、私有原始 tar 包或解密密钥。运行镜像通过严格 `.dockerignore` 限制输入，不含本机 `.local`。

`encrypted-transfer.py` 使用 cryptography 的 AES-256-GCM，随机 32 字节密钥和 12 字节 nonce，并对格式头进行认证。解密前校验认证标签，篡改或错误密钥不会创建明文输出。密钥独立存放，不能与密文一起上传到 GitHub，也不要贴到聊天或命令参数。完成迁移后移除临时加密附件。

本机先停止服务并使用 `transfer.py export` 导出一致性备份，再加密：

```bash
python3 scripts/encrypted-transfer.py encrypt \
  --input .local/rex-transfer.tar.gz \
  --output .local/rex-transfer.enc \
  --key-file .local/rex-transfer.key
```

脚本需要 `cryptography`；可以安装到单独的迁移虚拟环境。不要覆盖已有密钥或输出文件。

## 服务器拉取与还原

1. 从 GitHub 克隆 `Rex` 分支，在服务器私有目录下载 Release 的镜像、加密迁移包及 `SHA256SUMS`，运行 `sha256sum -c SHA256SUMS`。镜像通过 `docker load` 导入。推荐用带重试与断点续传的 curl 下载。
2. Ubuntu / Debian 上用 `apt-get install python3-cryptography` 准备解密依赖，或使用已安装该库的 Python 环境。
3. 通过已认证 SSH 的标准输入传递密钥，避免放进进程参数或环境变量。例如在本机执行下面命令；服务器输入/输出路径需要提前准备。

```bash
ssh root@你的服务器 \
  'python3 /opt/rex-telegram/scripts/encrypted-transfer.py decrypt --input /root/rex-migration/rex-transfer.enc --output /root/rex-migration/rex-transfer.tar.gz --key-stdin' \
  < .local/rex-transfer.key
```

4. 在服务器使用 `scripts/transfer.py import` 将明文包还原到 `deploy/data/`。该目录必须为空；导入保留原令牌并清除本机代理。将目录所有者设为 10001:10001，目录权限 700、文件权限 600。解密和还原完成后删除服务器临时明文包。
5. 在 `deploy/.env` 设置 `REX_PUBLIC_BASE_URL=https://你的域名` 和 `REX_PROXY_NETWORK=你的代理网络`。执行：

```bash
docker compose -p rex-telegram -f deploy/compose.proxy.yaml up -d --no-build
```

Compose 的镜像标签为 `rex-telegram:0.3.0`。反向代理通过同一 Docker 网络访问 `rex-telegram-catalog:8766`，或使用宿主机回环端口。HTTPS 入口必须保留 Range 请求并允许长时间流式响应。

## 验收

检查 `docker compose ps`、`http://127.0.0.1:8766/healthz` 和域名 HTTPS。无令牌访问目录应返回 401；携带原访问令牌应能读取 41 个 UP 主系列。检查 514 源视频、513 展示分集及旧详情 ID，播放和拖动新旧样本，最后关闭本机电脑再验证。

源码及运行镜像属于公开部署材料；迁移包的密钥、Telegram 授权和访问令牌始终保持私有。不要让本机与 VPS 同时运行同一个 Telegram 会话。

## 已有 Nginx Proxy Manager

`scripts/configure-existing-proxy.py` 使用 NPM 官方支持的 `/data/nginx/custom/http.conf` 入口，新增独立 Rex 配置，不编辑其他域名或 NPM 数据库。每次变更先备份；执行 `nginx -t` 通过才重载，验证失败则恢复文件。HTTP 阶段用于 Certbot webroot 验证，TLS 阶段引用专用证书，并建立每日 systemd 续期检查。

这个入口由配置文件管理，不会作为 Proxy Host 出现在 NPM 网页列表中。维护时查看 `nginx/custom/rex/` 和 `rex-telegram-cert-renew.timer`，不要再为同一域名创建重复的网页 Proxy Host。参考 [NPM 自定义配置说明](https://nginxproxymanager.com/advanced-config/#custom-nginx-configurations)。

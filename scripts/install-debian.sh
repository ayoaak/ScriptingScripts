#!/usr/bin/env bash
# Debian 12 / Altare Sandbox installer. Public code only; credentials come from a private transfer bundle.
set -euo pipefail
umask 077
APP=/opt/rex-telegram
DATA=/var/lib/rex-telegram
CONF=/etc/rex-telegram
PORT=8766
PUBLIC_URL=
ARCHIVE=
REPO="${REX_SOURCE_REPO:-https://github.com/ayoaak/ScriptingScripts.git}"
while (($#)); do
  case "$1" in
    --import|--port|--public-url)
      [[ $# -ge 2 ]] || { printf '缺少参数值：%s\n' "$1" >&2; exit 2; }
      case "$1" in --import) ARCHIVE="$2";; --port) PORT="$2";; --public-url) PUBLIC_URL="$2";; esac
      shift 2;;
    --help|-h)
      printf '用法：sudo bash install-debian.sh --import /root/rex-transfer.tar.gz --port 你的额外服务端口 --public-url https://你的HTTPS域名\n'
      exit 0;;
    *) printf '未知参数：%s\n' "$1" >&2; exit 2;;
  esac
done
[[ $EUID == 0 ]] || { printf '请使用 root 或 sudo 运行。\n' >&2; exit 1; }
. /etc/os-release
[[ "${ID:-}" == debian && "${VERSION_ID:-}" == 12 ]] || { printf '此脚本面向 Debian 12，检测到 %s。\n' "${PRETTY_NAME:-unknown}" >&2; exit 1; }
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && ((10#$PORT>=1024 && 10#$PORT<=65535)) || { printf '服务端口必须为 1024–65535。\n' >&2; exit 2; }
[[ -n "$PUBLIC_URL" ]] || { printf '请通过 --public-url 指定 Altare 分配的 HTTPS 地址。\n' >&2; exit 2; }
[[ "$PUBLIC_URL" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?/?$ ]] || { printf 'HTTPS 地址格式无效，不应带路径或令牌。\n' >&2; exit 2; }
PUBLIC_URL="${PUBLIC_URL%/}"
if [[ ! -f "$DATA/config.json" ]]; then
  [[ -n "$ARCHIVE" && -f "$ARCHIVE" ]] || { printf '首次安装需要 --import 私有迁移包，请先在本机导出并上传。\n' >&2; exit 2; }
fi
if [[ -e "$APP" && ! -f "$APP/.rex-managed" ]]; then
  printf '%s 已存在且不属于此安装器；停止以免覆盖其他项目。\n' "$APP" >&2; exit 1
fi
export DEBIAN_FRONTEND=noninteractive
APT=(apt-get -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30)
"${APT[@]}" update
"${APT[@]}" install -y --no-install-recommends ca-certificates curl git python3 python3-venv python3-pip supervisor
id rex-telegram >/dev/null 2>&1 || useradd --system --user-group --home-dir "$DATA" --shell /usr/sbin/nologin rex-telegram
install -d -m 755 "$APP"
install -d -m 700 "$DATA" "$CONF" /var/log/rex-telegram
if [[ ! -d "$APP/.git" ]]; then
  # Mark this installation so later runs refuse unrelated directories.
  rmdir "$APP"
  git clone --branch Rex --single-branch "$REPO" "$APP"
  touch "$APP/.rex-managed"
else
  git -C "$APP" fetch origin Rex
  git -C "$APP" merge --ff-only origin/Rex
fi
chmod 755 "$APP"
if [[ ! -x "$APP/.venv/bin/python" ]]; then python3 -m venv "$APP/.venv"; fi
for attempt in 1 2 3; do
  if "$APP/.venv/bin/python" -m pip install --disable-pip-version-check --no-cache-dir \
      --index-url https://pypi.org/simple --timeout 30 --retries 3 -r "$APP/requirements.lock.txt"; then
    break
  fi
  if [[ "$attempt" == 3 ]]; then printf 'Python 依赖下载失败，请检查网络后重新运行安装器。\n' >&2; exit 1; fi
  sleep 3
done
"$APP/.venv/bin/python" -m pip check
# The checkout and venv contain public code only; the service user must be able to traverse them.
chmod -R a+rX "$APP"
if [[ ! -f "$DATA/config.json" ]]; then
  python3 "$APP/scripts/transfer.py" import --data "$DATA" --archive "$ARCHIVE"
fi
chown -R rex-telegram:rex-telegram "$DATA" /var/log/rex-telegram
find "$DATA" -type d -exec chmod 700 {} +
find "$DATA" -type f -exec chmod 600 {} +
if [[ -f "$CONF/mode" && -x /usr/local/bin/rex-telegram ]]; then
  if [[ "$(cat "$CONF/mode")" == systemd ]]; then
    /usr/local/bin/rex-telegram stop
  elif state=$(supervisorctl -c "$CONF/supervisord.conf" status rex-telegram 2>/dev/null); then
    /usr/local/bin/rex-telegram stop
  elif [[ "$state" == *STOPPED* || "$state" == *EXITED* || "$state" == *FATAL* ]]; then
    : # An already stopped managed service is safe to update.
  elif supervisorctl -c "$CONF/supervisord.conf" pid >/dev/null 2>&1; then
    printf '已有进程管理状态异常，停止更新，请先运行 rex-telegram logs。\n' >&2; exit 1
  fi
fi
# Reject a collision before starting. Altare's SSH port must not be reused for HTTP.
python3 - "$PORT" <<'PY'
import socket,sys
s=socket.socket()
s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
try:s.bind(('0.0.0.0',int(sys.argv[1])))
except OSError:raise SystemExit('服务端口已占用；请在 Altare Network 分配额外端口，不能使用 SSH 端口。')
finally:s.close()
PY
cat > "$CONF/runtime.env" <<EOF
REX_DATA_DIR=$DATA
REX_PUBLIC_BASE_URL=$PUBLIC_URL
REX_PROXY=
PYTHONDONTWRITEBYTECODE=1
PYTHONUNBUFFERED=1
EOF
cat > "$CONF/run" <<EOF
#!/usr/bin/env bash
set -euo pipefail
set -a
source $CONF/runtime.env
set +a
cd $APP
exec $APP/.venv/bin/python -B telegram_probe.py --catalog --skip-profiles --serve --headless --host 0.0.0.0 --port $PORT
EOF
chmod 750 "$CONF/run"
chown root:rex-telegram "$CONF" "$CONF/run" "$CONF/runtime.env"
chmod 750 "$CONF"
chmod 640 "$CONF/runtime.env"
MODE=supervisor
if [[ -d /run/systemd/system ]] && systemctl show-environment >/dev/null 2>&1; then
  MODE=systemd
  cat > /etc/systemd/system/rex-telegram.service <<EOF
[Unit]
Description=Rex Telegram catalog and streaming bridge
After=network-online.target
Wants=network-online.target
[Service]
Type=simple
User=rex-telegram
Group=rex-telegram
ExecStart=$CONF/run
Restart=on-failure
RestartSec=10
UMask=0077
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable rex-telegram
  systemctl restart rex-telegram
else
  cat > "$CONF/supervisord.conf" <<EOF
[unix_http_server]
file=/run/rex-telegram-supervisor.sock
chmod=0700
[supervisord]
logfile=/var/log/rex-telegram/supervisord.log
pidfile=/run/rex-telegram-supervisord.pid
childlogdir=/var/log/rex-telegram
[rpcinterface:supervisor]
supervisor.rpcinterface_factory=supervisor.rpcinterface:make_main_rpcinterface
[supervisorctl]
serverurl=unix:///run/rex-telegram-supervisor.sock
[program:rex-telegram]
command=$CONF/run
user=rex-telegram
autostart=true
autorestart=true
startsecs=5
startretries=20
stopasgroup=true
killasgroup=true
stdout_logfile=/var/log/rex-telegram/service.log
stdout_logfile_maxbytes=10MB
stdout_logfile_backups=3
redirect_stderr=true
EOF
  chmod 600 "$CONF/supervisord.conf"
  if /usr/bin/supervisorctl -c "$CONF/supervisord.conf" pid >/dev/null 2>&1; then
    /usr/bin/supervisorctl -c "$CONF/supervisord.conf" reread
    /usr/bin/supervisorctl -c "$CONF/supervisord.conf" update
    /usr/bin/supervisorctl -c "$CONF/supervisord.conf" start rex-telegram
  else
    /usr/bin/supervisord -c "$CONF/supervisord.conf"
  fi
fi
printf '%s\n' "$MODE" > "$CONF/mode"
cat > /usr/local/bin/rex-telegram <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
CONF=/etc/rex-telegram
[[ $EUID == 0 ]] || { echo '请使用 root 或 sudo'; exit 1; }
action="${1:-status}"
case "$action" in
 start|stop|restart|status)
  if [[ "$(cat "$CONF/mode")" == systemd ]]; then
   exec systemctl "$action" rex-telegram
  fi
  if ! supervisorctl -c "$CONF/supervisord.conf" pid >/dev/null 2>&1; then
   if [[ "$action" == start || "$action" == restart ]]; then
    exec supervisord -c "$CONF/supervisord.conf"
   fi
   echo '管理进程未启动；执行 rex-telegram start'; exit 1
  fi
  exec supervisorctl -c "$CONF/supervisord.conf" "$action" rex-telegram;;
 logs)
  if [[ "$(cat "$CONF/mode")" == systemd ]]; then exec journalctl -u rex-telegram -n 100 --no-pager; fi
  exec tail -n 100 /var/log/rex-telegram/service.log;;
 *) echo '用法：rex-telegram {start|stop|restart|status|logs}'; exit 2;;
esac
EOF
chmod 755 /usr/local/bin/rex-telegram
printf '\n已安装，正在等待首次频道同步和健康检查……\n'
READY=0
for ((i=0;i<60;i++)); do
 if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then READY=1; break; fi
 sleep 2
done
if ((READY==0)); then
 printf '服务尚未就绪，请执行 rex-telegram logs；目录与会话未删除。\n' >&2; exit 1
fi
printf '\n服务已启动。Rex 服务地址：%s\n访问令牌沿用原配置；不要复制到聊天中。\n' "$PUBLIC_URL"
printf '管理：rex-telegram status / logs / restart / stop\n'
if [[ "$MODE" == supervisor ]]; then
 printf 'Altare Sandbox 重启后需执行 rex-telegram start；可将此命令配置到平台支持的启动入口。\n'
fi
printf '请从手机蜂窝网络打开上述域名的 /healthz 并测试 Rex 播放，再确认本机可以关闭。\n'

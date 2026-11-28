#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
mode="${1:-qr}"
if [[ ! -x .venv/bin/python ]] || ! .venv/bin/python -c 'import telethon, aiohttp, python_socks, qrcode, PIL' >/dev/null 2>&1; then
  bash scripts/setup.sh
fi
if [[ "$mode" == "cli" ]]; then
  exec .venv/bin/python -B telegram_probe.py --catalog --serve --host 0.0.0.0
fi
if [[ "$(uname -s)" != "Darwin" ]]; then
  printf '原生弹窗仅支持 macOS；其他系统请使用 start-probe.command 或 Python 命令行。\n' >&2
  exit 1
fi
mkdir -p .local/RexTelegramDialog.app/Contents/MacOS
chmod 700 .local
cp dialog-Info.plist .local/RexTelegramDialog.app/Contents/Info.plist
if [[ ! -x .local/RexTelegramDialog.app/Contents/MacOS/dialog-helper || local-dialog.swift -nt .local/RexTelegramDialog.app/Contents/MacOS/dialog-helper ]]; then
  command -v swiftc >/dev/null || { printf '需要 Xcode Command Line Tools，请先执行 xcode-select --install。\n' >&2; exit 1; }
  mkdir -p .local/swift-cache
  swiftc -module-cache-path .local/swift-cache local-dialog.swift -o .local/RexTelegramDialog.app/Contents/MacOS/dialog-helper
fi
case "$mode" in
  qr) exec .venv/bin/python -B telegram_probe.py --catalog --dialogs --qr --serve --host 0.0.0.0 ;;
  dialogs) exec .venv/bin/python -B telegram_probe.py --catalog --dialogs --serve --host 0.0.0.0 ;;
  *) printf '未知启动方式：%s\n' "$mode" >&2; exit 1 ;;
esac

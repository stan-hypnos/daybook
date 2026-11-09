#!/bin/bash
# Daybook 启动脚本（macOS）：双击即可。
# 服务在后台常驻，浏览器打开后这个终端窗口会自动关闭。
cd "$(dirname "$0")" || exit 1

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

# 记住当前这个终端窗口，收尾时只关它自己，不动用户别的窗口/标签
WIN_ID=""
if [ "$TERM_PROGRAM" = "Apple_Terminal" ]; then
  WIN_ID=$(osascript -e 'tell application "Terminal" to id of front window' 2>/dev/null)
fi

PORT="${PORT:-7788}"
URL="http://127.0.0.1:${PORT}/"
PID_FILE="/tmp/daybook-server.pid"
LOG_FILE="/tmp/daybook-server.log"

if ! command -v node >/dev/null 2>&1; then
  for p in "$HOME/.nvm/versions/node"/*/bin /usr/local/bin /opt/homebrew/bin; do
    if [ -x "$p/node" ]; then PATH="$p:$PATH"; break; fi
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  没找到 Node.js。"
  echo "  装一个就好：https://nodejs.org  （选 LTS 版本，装完再双击这个文件）"
  echo ""
  read -n 1 -s -r -p "  按任意键关闭…"
  exit 1
fi

running() { curl -s -m 2 -o /dev/null "${URL}api/status"; }

# 已经有一个在跑：直接开页面，关掉这个窗口
if running; then
  [ "$DAYBOOK_NO_UI" = "1" ] || open "$URL"
  nohup bash tools/close-terminal.sh "$WIN_ID" >/dev/null 2>&1 &
  exit 0
fi

# 后台拉起服务（脱离终端，关窗口不会停服务）
DAYBOOK_NO_OPEN=1 nohup node web/server.js > "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
disown 2>/dev/null || true

# 等服务就绪（最多 10 秒）
i=0
while [ "$i" -lt 20 ]; do
  if running; then break; fi
  sleep 0.5
  i=$((i + 1))
done

if running; then
  [ "$DAYBOOK_NO_UI" = "1" ] || open "$URL"
  nohup bash tools/close-terminal.sh "$WIN_ID" >/dev/null 2>&1 &
  exit 0
fi

# 没起来：把日志亮出来，窗口留着让人看清原因
echo ""
echo "  服务没起来。日志最后几行："
echo ""
tail -n 20 "$LOG_FILE"
echo ""
read -n 1 -s -r -p "  按任意键关闭…"
exit 1

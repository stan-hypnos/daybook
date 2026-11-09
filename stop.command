#!/bin/bash
# Daybook 停止脚本（macOS）：双击即可，服务在后台跑着，用它收工
cd "$(dirname "$0")" || exit 1

WIN_ID=""
if [ "$TERM_PROGRAM" = "Apple_Terminal" ]; then
  WIN_ID=$(osascript -e 'tell application "Terminal" to id of front window' 2>/dev/null)
fi

PORT="${PORT:-7788}"
PIDS=$(lsof -ti tcp:"$PORT" 2>/dev/null)

if [ -z "$PIDS" ]; then
  echo "  服务本来就没在跑。"
else
  echo "$PIDS" | xargs kill 2>/dev/null
  sleep 0.6
  PIDS=$(lsof -ti tcp:"$PORT" 2>/dev/null)
  [ -n "$PIDS" ] && echo "$PIDS" | xargs kill -9 2>/dev/null
  echo "  已停止（端口 $PORT 空出来了）。日记都已经存好。"
fi

rm -f /tmp/daybook-server.pid
nohup bash tools/close-terminal.sh "$WIN_ID" >/dev/null 2>&1 &
exit 0

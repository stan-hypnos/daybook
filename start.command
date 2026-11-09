#!/bin/bash
# Daybook 启动脚本（macOS）：双击即可
cd "$(dirname "$0")" || exit 1

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  # 常见位置兜底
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

echo "  正在启动 Daybook…（关掉这个窗口就会停止）"
node web/server.js "$@"
code=$?

# 已经有一个在跑时，服务会直接打开页面并以 0 退出：这种情况窗口自动结束，不用按键
if [ "$code" -eq 0 ] && [ "$DAYBOOK_KEEP_WINDOW" != "1" ]; then
  exit 0
fi

echo ""
read -n 1 -s -r -p "  服务已停止，按任意键关闭…"

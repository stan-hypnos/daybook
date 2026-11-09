#!/bin/bash
# Daybook 局域网启动脚本（macOS）：让另一台电脑用浏览器连过来
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  for p in "$HOME/.nvm/versions/node"/*/bin; do
    if [ -x "$p/node" ]; then PATH="$p:$PATH"; break; fi
  done
fi
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  没找到 Node.js，先装 https://nodejs.org 的 LTS 版本。"
  echo ""
  read -n 1 -s -r -p "  按任意键关闭…"
  exit 1
fi
echo "  以局域网模式启动：终端里会打印出内网地址，另一台电脑照那个地址访问。"
node web/server.js --lan
code=$?

if [ "$code" -eq 0 ] && [ "$DAYBOOK_KEEP_WINDOW" != "1" ]; then
  exit 0
fi

echo ""
read -n 1 -s -r -p "  服务已停止，按任意键关闭…"

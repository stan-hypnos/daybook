#!/bin/bash
# 由 start.command / stop.command 在后台调用：等父 shell 退出后再关掉它自己那个终端窗口，
# 这样不会触发 Terminal 的“进程仍在运行，是否终止”提示。
WIN_ID="$1"
sleep 1.2
if [ -n "$WIN_ID" ]; then
  osascript >/dev/null 2>&1 <<APPLESCRIPT
tell application "Terminal"
  try
    set w to first window whose id is ${WIN_ID}
    if (count of tabs of w) > 1 then
      close (selected tab of w) saving no
    else
      close w saving no
    end if
  end try
end tell
APPLESCRIPT
fi

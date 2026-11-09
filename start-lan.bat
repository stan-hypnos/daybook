@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Daybook (LAN)

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   没找到 Node.js，先装 https://nodejs.org 的 LTS 版本。
  echo.
  pause
  exit /b 1
)

echo   以局域网模式启动：地址会打印在下面，另一台电脑照那个地址访问。
node web\server.js --lan
if not errorlevel 1 exit /b 0

echo.
pause

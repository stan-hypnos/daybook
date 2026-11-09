@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Daybook

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   没找到 Node.js。
  echo   装一个就好：https://nodejs.org  ^（选 LTS 版本，装完再双击这个文件^）
  echo.
  pause
  exit /b 1
)

echo   正在启动 Daybook…（关掉这个窗口就会停止）
node web\server.js %*
if not errorlevel 1 exit /b 0

echo.
pause

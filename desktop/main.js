'use strict';
/* Daybook 桌面版：把网页版原样装进一个窗口
   启动本机服务（和双击 start.command 跑的是同一份 web/server.js），
   窗口直接加载 http://127.0.0.1:<port> —— 界面就是网页版那一套，改一处两端都生效 */

const { app, BrowserWindow, shell, dialog } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const os = require('os');

const APP_ROOT = path.join(__dirname, '..');
const SERVER = path.join(APP_ROOT, 'web', 'server.js');
const PORT_FROM = 7788;
const PORT_TRIES = 12;

let mainWindow = null;
let child = null;
let childPort = null;
let quitting = false;

/* --------------------------- 服务发现与启动 --------------------------- */

function getJson(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/status', timeout: 1200 },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

// 已经有一个 Daybook 服务在跑（比如用户自己双击过 start.command），直接用它
async function findRunning() {
  for (let i = 0; i < PORT_TRIES; i++) {
    const port = PORT_FROM + i;
    const st = await getJson(port);
    if (st && typeof st.initialized === 'boolean') return port;
  }
  return null;
}

function portIsFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function firstFreePort() {
  for (let i = 0; i < PORT_TRIES; i++) {
    const port = PORT_FROM + i;
    if (await portIsFree(port)) return port;
  }
  return PORT_FROM + PORT_TRIES;
}

async function startServer() {
  const port = await firstFreePort();
  const env = {
    ...process.env,
    DAYBOOK_NO_OPEN: '1', // 不要在系统浏览器里再开一个
    DAYBOOK_NO_PROBE: '1', // 端口探测由这边做过了
    PORT: String(port),
    ELECTRON_RUN_AS_NODE: '1', // 用 Electron 自带的 node 跑服务，不带 Node.js 也能用
  };
  child = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => process.stdout.write('[daybook] ' + d));
  child.stderr.on('data', (d) => process.stderr.write('[daybook] ' + d));
  child.on('exit', (code) => {
    child = null;
    if (!quitting) {
      dialog.showErrorBox(
        'Daybook 服务停止运行',
        `本机服务退出了（退出码 ${code}）。日记文件没有被改动，重新打开 App 即可。`
      );
    }
  });
  return port;
}

async function waitForServer(port, deadlineMs = 12000) {
  const started = Date.now();
  while (Date.now() - started < deadlineMs) {
    const st = await getJson(port);
    if (st && typeof st.initialized === 'boolean') return st;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/* ------------------------------- window ------------------------------- */

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'Daybook 日课',
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#F7F4EE',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/`);
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 自检用：设 DAYBOOK_DEBUG=1 时，把窗口实际加载的地址和界面自检结果打到日志
  if (process.env.DAYBOOK_DEBUG) {
    mainWindow.webContents.once('did-finish-load', async () => {
      const info = await mainWindow.webContents.executeJavaScript(
        `JSON.stringify({
           url: location.href,
           title: document.title,
           editor: !!document.querySelector('#editor'),
           blk: document.querySelectorAll('.blk').length,
           hasUnlock: !!document.querySelector('#unlockBtn, #passphrase, #unlock')
         })`
      );
      console.log('SELFCHECK ' + info);
    });
  }

  // 页面里的外链（比如 GitHub）走系统浏览器，不在 App 里开新窗口
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ------------------------------ lifecycle ------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // 安全：只允许本机回环地址，不监听局域网
    delete process.env.DAYBOOK_HOST;

    let port = await findRunning();
    if (port) {
      childPort = null; // 复用已有的服务，退出时不杀它
    } else {
      port = await startServer();
      childPort = port;
      const ok = await waitForServer(port);
      if (!ok) {
        dialog.showErrorBox(
          '启动失败',
          '本机日记服务没能在 12 秒内起来。请确认日记文件夹可写，或改用 start.command 启动。'
        );
        app.quit();
        return;
      }
    }
    createWindow(port);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(port);
    });
  });
}

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  quitting = true;
  if (child && childPort) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  }
});

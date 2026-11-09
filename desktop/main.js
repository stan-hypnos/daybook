'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');

const store = require('../lib/store');

const DEFAULT_VAULT = path.join(os.homedir(), 'Documents', 'DiaryVault');
const VAULT_OVERRIDE = process.env.DAYBOOK_VAULT ? path.resolve(process.env.DAYBOOK_VAULT) : null;

let settings = { vaultPath: DEFAULT_VAULT, theme: 'system', preview: false };
let watcher = null;
let watchTimer = null;
let mainWindow = null;

/* ------------------------------ settings ------------------------------ */

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

async function loadSettings() {
  try {
    const parsed = JSON.parse(await fsp.readFile(settingsFile(), 'utf8'));
    settings = { ...settings, ...parsed };
  } catch {
    /* 首次启动，用默认值 */
  }
  if (!settings.vaultPath) settings.vaultPath = DEFAULT_VAULT;
  if (VAULT_OVERRIDE) settings.vaultPath = VAULT_OVERRIDE;
  await fsp.mkdir(settings.vaultPath, { recursive: true });
  store.setVault(settings.vaultPath);
  return settings;
}

async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  await fsp.mkdir(app.getPath('userData'), { recursive: true });
  await fsp.writeFile(settingsFile(), JSON.stringify(settings, null, 2), 'utf8');
  if (patch.vaultPath) {
    await fsp.mkdir(settings.vaultPath, { recursive: true });
    store.setVault(settings.vaultPath);
    startWatcher();
  }
  return settings;
}

/* --------------------- 监听文件夹（Syncthing 改动） --------------------- */

function startWatcher() {
  if (watcher) {
    try {
      watcher.close();
    } catch {
      /* ignore */
    }
    watcher = null;
  }
  try {
    watcher = fs.watch(settings.vaultPath, { recursive: true }, (event, filename) => {
      if (filename && /\.tmp-\d+$/.test(String(filename))) return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('vault:changed', { at: Date.now() });
        }
      }, 500);
    });
    watcher.on('error', () => {});
  } catch {
    /* 目录不存在或系统不支持递归监听：应用照常用，只是不自动刷新 */
  }
}

/* ------------------------------- window ------------------------------- */

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'Daybook 日记',
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#171614' : '#F7F4EE',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (process.env.DAYBOOK_SNAP) {
      setTimeout(async () => {
        try {
          if (process.env.DAYBOOK_METRICS) {
            const metrics = await mainWindow.webContents.executeJavaScript(
              `JSON.stringify({
                 innerWidth,
                 bodyScrollWidth: document.body.scrollWidth,
                 statusbar: document.querySelector('.statusbar').getBoundingClientRect().toJSON(),
                 deleteBtn: document.getElementById('btnDelete').getBoundingClientRect().toJSON(),
                 scale: window.devicePixelRatio
               })`
            );
            console.log('METRICS ' + metrics);
          }
          const image = await mainWindow.webContents.capturePage();
          await fsp.writeFile(process.env.DAYBOOK_SNAP, image.toPNG());
        } catch (err) {
          console.error('snapshot failed', err);
        }
        app.quit();
      }, 1500);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/* --------------------------------- ipc --------------------------------- */

ipcMain.handle('settings:get', async () => ({
  ...settings,
  version: app.getVersion(),
  platform: process.platform,
  home: os.homedir(),
}));

ipcMain.handle('settings:update', async (_e, patch) => saveSettings(patch || {}));

ipcMain.handle('vault:choose', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: '选择日记文件夹',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: settings.vaultPath,
  });
  if (res.canceled || !res.filePaths[0]) return null;
  return saveSettings({ vaultPath: res.filePaths[0] });
});

ipcMain.handle('vault:reveal', async () => {
  await shell.openPath(settings.vaultPath);
  return true;
});

ipcMain.handle('vault:list', async () => ({
  items: await store.listEntries(),
  conflicts: await store.findConflicts(),
  vaultPath: settings.vaultPath,
}));

ipcMain.handle('vault:search', async (_e, q) => store.searchEntries(q));

ipcMain.handle('entry:read', async (_e, date) => store.readEntry(date));

ipcMain.handle('entry:write', async (_e, date, data) => store.writeEntry(date, data));

ipcMain.handle('entry:delete', async (_e, date) => {
  const file = store.entryPath(date);
  if (!fs.existsSync(file)) return { ok: true };
  await shell.trashItem(file);
  return { ok: true };
});

/* ------------------------------ lifecycle ------------------------------ */

app.whenReady().then(async () => {
  await loadSettings();
  startWatcher();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (watcher) watcher.close();
});

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('daybook', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  revealVault: () => ipcRenderer.invoke('vault:reveal'),
  listEntries: () => ipcRenderer.invoke('vault:list'),
  search: (q) => ipcRenderer.invoke('vault:search', q),
  readEntry: (date) => ipcRenderer.invoke('entry:read', date),
  writeEntry: (date, data) => ipcRenderer.invoke('entry:write', date, data),
  deleteEntry: (date) => ipcRenderer.invoke('entry:delete', date),
  quit: () => ipcRenderer.invoke('app:quit'),
  onVaultChanged: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('vault:changed', handler);
    return () => ipcRenderer.removeListener('vault:changed', handler);
  },
});

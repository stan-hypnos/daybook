'use strict';
/* 明文仓库（桌面版用）：<vault>/<YYYY>/<YYYY-MM-DD>.md
   文本格式与解析规则都在 model.js，这里只负责磁盘 */

const fsp = require('fs/promises');
const path = require('path');
const model = require('./model');

let vaultPath = null;

function setVault(dir) {
  vaultPath = path.resolve(dir);
  return vaultPath;
}

function getVault() {
  if (!vaultPath) throw new Error('vault 未初始化');
  return vaultPath;
}

function entryPath(date) {
  if (!model.isDateString(date)) throw new Error('日期格式不对');
  return path.join(getVault(), date.slice(0, 4), date + '.md');
}

async function collectEntryFiles(dir, out = []) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name.startsWith('.')) continue;
      await collectEntryFiles(full, out);
    } else if (/^\d{4}-\d{2}-\d{2}\.md$/.test(ent.name)) {
      out.push(full);
    } else if (ent.name.includes('.sync-conflict-') && ent.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

async function readMeta(file, date) {
  const stat = await fsp.stat(file);
  let raw = '';
  try {
    raw = await fsp.readFile(file, 'utf8');
  } catch {
    raw = '';
  }
  const { meta, body } = model.parseFrontmatter(raw);
  return {
    date,
    mood: meta.mood || '',
    weather: meta.weather || '',
    tags: meta.tags || [],
    words: model.countWords(body),
    preview: model.plainText(body).slice(0, 90),
    mtime: stat.mtimeMs,
    conflict: file.includes('.sync-conflict-'),
  };
}

async function listEntries() {
  const files = await collectEntryFiles(getVault());
  const items = [];
  for (const file of files) {
    const name = path.basename(file, '.md');
    if (!model.isDateString(name)) continue;
    if (file.includes('.sync-conflict-')) continue; // 冲突副本单独提示，不进列表
    try {
      items.push(await readMeta(file, name));
    } catch {
      /* 跳过读不出来的文件 */
    }
  }
  items.sort((a, b) => (a.date < b.date ? 1 : -1));
  return items;
}

async function findConflicts() {
  const files = await collectEntryFiles(getVault());
  return files.filter((f) => f.includes('.sync-conflict-')).map((f) => path.basename(f));
}

async function readEntry(date) {
  const file = entryPath(date);
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const { meta, body } = model.parseFrontmatter(raw);
    const stat = await fsp.stat(file);
    return {
      date,
      exists: true,
      mood: meta.mood || '',
      weather: meta.weather || '',
      tags: meta.tags || [],
      body,
      mtime: stat.mtimeMs,
    };
  } catch {
    return { date, exists: false, mood: '', weather: '', tags: [], body: '', mtime: 0 };
  }
}

async function writeEntry(date, data) {
  const file = entryPath(date);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const content = model.serializeEntry(date, data);
  const tmp = file + '.tmp-' + Date.now();
  await fsp.writeFile(tmp, content, 'utf8');
  await fsp.rename(tmp, file);
  const stat = await fsp.stat(file);
  return { ok: true, mtime: stat.mtimeMs, path: file };
}

async function searchEntries(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const files = await collectEntryFiles(getVault());
  const hits = [];
  for (const file of files) {
    if (file.includes('.sync-conflict-')) continue;
    const name = path.basename(file, '.md');
    if (!model.isDateString(name)) continue;
    let raw = '';
    try {
      raw = await fsp.readFile(file, 'utf8');
    } catch {
      continue;
    }
    const { meta, body } = model.parseFrontmatter(raw);
    const hay = (body + ' ' + (meta.tags || []).join(' ')).toLowerCase();
    if (hay.indexOf(q) === -1) continue;
    const plain = model.plainText(body);
    const at = plain.toLowerCase().indexOf(q);
    const snippet =
      at === -1
        ? plain.slice(0, 60)
        : plain.slice(Math.max(0, at - 24), Math.min(plain.length, at + q.length + 36));
    hits.push({ date: name, snippet, tags: meta.tags || [] });
  }
  hits.sort((a, b) => (a.date < b.date ? 1 : -1));
  return hits.slice(0, 60);
}

module.exports = {
  setVault,
  getVault,
  entryPath,
  listEntries,
  findConflicts,
  readEntry,
  writeEntry,
  searchEntries,
};

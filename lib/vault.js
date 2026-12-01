'use strict';
/* 加密仓库（网页版用）
   <vault>/.daybook/config.json   盐 + 被 KEK 包裹的主密钥
   <vault>/<YYYY>/<YYYY-MM-DD>.md.enc   整天内容（frontmatter + 正文）的密文

   信封加密：主密钥随机生成且从不上盘明文；改密码只重写 config.json，不碰任何日记文件。
   仓库目录内除了 .daybook 之外看不到任何可读内容。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const model = require('./model');
const { KDF, randomBytesB64, deriveKek, seal, open, sealBuffer, openBuffer, newMasterKey } = require('./crypto');

// 一天可以有多篇：2026-12-01.md.enc / 2026-12-01-2.md.enc / 2026-12-01-3.md.enc …
// 序号 1 不写后缀，老文件因此原样兼容
const ENTRY_RE = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.md\.enc$/;

/** 一篇日记的编号：日期，或「日期-序号」 */
function parseEntryId(id) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:-(\d+))?$/.exec(String(id || '').trim());
  if (!m || !model.isDateString(m[1])) return null;
  const seq = m[2] ? Number(m[2]) : 1;
  if (!Number.isInteger(seq) || seq < 1 || seq > 999) return null;
  const date = m[1];
  return { date, seq, id: seq === 1 ? date : `${date}-${seq}`, year: date.slice(0, 4) };
}

function entryIdFromFile(base) {
  const m = ENTRY_RE.exec(base);
  if (!m) return null;
  const seq = m[2] ? Number(m[2]) : 1;
  return { date: m[1], seq, id: seq === 1 ? m[1] : `${m[1]}-${seq}`, year: m[1].slice(0, 4) };
}

class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

class EncryptedVault {
  constructor(dir) {
    this.dir = path.resolve(dir);
    this.masterKey = null;
    this.cache = new Map(); // file -> { mtime, meta, body }
    fs.mkdirSync(this.dir, { recursive: true });
  }

  get metaDir() {
    return path.join(this.dir, '.daybook');
  }

  get configPath() {
    return path.join(this.metaDir, 'config.json');
  }

  /* ---------------------------- 密钥 ---------------------------- */

  isInitialized() {
    return fs.existsSync(this.configPath);
  }

  isUnlocked() {
    return !!this.masterKey;
  }

  readConfig() {
    try {
      return JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    } catch {
      return null;
    }
  }

  writeConfig(config) {
    fs.mkdirSync(this.metaDir, { recursive: true });
    const tmp = this.configPath + '.tmp-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
    fs.renameSync(tmp, this.configPath);
  }

  /** 首次设置密码；顺手把仓库里遗留的明文 .md 收进密文。返回导入条数 */
  setup(password) {
    if (this.isInitialized()) throw new VaultError('ALREADY_INITIALIZED', '这个文件夹已经设置过密码');
    if (!password || String(password).length < 6) {
      throw new VaultError('WEAK_PASSWORD', '密码至少 6 位');
    }
    const salt = randomBytesB64(16);
    const kek = deriveKek(password, salt, KDF);
    const masterKey = newMasterKey();
    this.writeConfig({
      v: 1,
      salt,
      n: KDF.n,
      r: KDF.r,
      p: KDF.p,
      wrap: seal(masterKey, kek),
    });
    this.masterKey = masterKey;
    return this.importPlaintext();
  }

  unlock(password) {
    const config = this.readConfig();
    if (!config) throw new VaultError('NO_CONFIG', '这个文件夹还没有设置密码');
    const kek = deriveKek(password, config.salt, {
      n: config.n || KDF.n,
      r: config.r || KDF.r,
      p: config.p || KDF.p,
      maxmem: KDF.maxmem,
      keyLen: KDF.keyLen,
    });
    try {
      this.masterKey = Buffer.from(open(config.wrap, kek));
    } catch {
      this.masterKey = null;
      throw new VaultError('BAD_PASSWORD', '密码不对');
    }
    this.cache.clear();
    return true;
  }

  lock() {
    this.masterKey = null;
    this.cache.clear();
  }

  /** 改密码：只重写 config.json，日记文件一个都不动 */
  changePassword(oldPassword, newPassword) {
    if (!this.isUnlocked()) throw new VaultError('LOCKED', '先解锁');
    if (!newPassword || String(newPassword).length < 6) {
      throw new VaultError('WEAK_PASSWORD', '密码至少 6 位');
    }
    const config = this.readConfig();
    const oldKek = deriveKek(oldPassword, config.salt, {
      n: config.n,
      r: config.r,
      p: config.p,
      maxmem: KDF.maxmem,
      keyLen: KDF.keyLen,
    });
    try {
      const probe = Buffer.from(open(config.wrap, oldKek));
      if (!probe.equals(this.masterKey)) throw new Error('mismatch');
    } catch {
      throw new VaultError('BAD_PASSWORD', '当前密码不对');
    }
    const salt = randomBytesB64(16);
    const kek = deriveKek(newPassword, salt, KDF);
    this.writeConfig({
      v: 1,
      salt,
      n: KDF.n,
      r: KDF.r,
      p: KDF.p,
      wrap: seal(this.masterKey, kek),
    });
    return true;
  }

  /* ---------------------------- 文件 ---------------------------- */

  requireKey() {
    if (!this.masterKey) throw new VaultError('LOCKED', '需要先解锁');
    return this.masterKey;
  }

  entryFile(id) {
    const p = parseEntryId(id);
    if (!p) throw new VaultError('BAD_DATE', '日记编号不对（应为 2026-12-01 或 2026-12-01-2）');
    return path.join(this.dir, p.year, p.id + '.md.enc');
  }

  encryptToFile(file, plaintext) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const blob = JSON.stringify(seal(Buffer.from(plaintext, 'utf8'), this.requireKey()));
    const tmp = file + '.tmp-' + Date.now();
    fs.writeFileSync(tmp, blob, 'utf8');
    fs.renameSync(tmp, file);
    return fs.statSync(file).mtimeMs;
  }

  decryptFile(file) {
    const raw = fs.readFileSync(file, 'utf8');
    const envelope = JSON.parse(raw);
    return open(envelope, this.requireKey()).toString('utf8');
  }

  walk() {
    const out = [];
    const walk = (dir) => {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name.startsWith('.')) continue;
          walk(full);
        } else if (ENTRY_RE.test(ent.name) || (ent.name.includes('.sync-conflict-') && ent.name.endsWith('.md.enc'))) {
          if (!ent.name.includes('.tmp-')) out.push(full);
        }
      }
    };
    walk(this.dir);
    return out;
  }

  load(file, date) {
    const mtime = fs.statSync(file).mtimeMs;
    const cached = this.cache.get(file);
    if (cached && cached.mtime === mtime) return cached;
    let plaintext = '';
    let meta = { mood: '', weather: '', tags: [] };
    let body = '';
    try {
      plaintext = this.decryptFile(file);
      const parsed = model.parseFrontmatter(plaintext);
      meta = parsed.meta;
      body = parsed.body;
    } catch (err) {
      // 密钥不对或文件损坏：标记出来，不让一条坏文件拖垮整个列表
      const entry = { mtime, broken: true, date, meta, body: '' };
      this.cache.set(file, entry);
      return entry;
    }
    const entry = { mtime, broken: false, date, meta, body, words: model.countWords(body), plain: model.plainText(body) };
    this.cache.set(file, entry);
    return entry;
  }

  /* ---------------------------- 对外 API ---------------------------- */

  list() {
    this.requireKey();
    const files = this.walk();
    const items = [];
    const conflicts = [];
    const stamps = [];

    for (const file of files) {
      const base = path.basename(file);
      const p = entryIdFromFile(base);
      if (!p) {
        conflicts.push(base);
        continue;
      }
      const loaded = this.load(file, p.id);
      stamps.push(base + ':' + loaded.mtime);
      if (loaded.broken) {
        conflicts.push(base + '（无法解密）');
        continue;
      }
      items.push({
        id: p.id,
        date: p.date,
        seq: p.seq,
        mood: loaded.meta.mood || '',
        weather: loaded.meta.weather || '',
        time: loaded.meta.time || '',
        tags: loaded.meta.tags || [],
        words: loaded.words,
        preview: loaded.plain.slice(0, 90),
        mtime: loaded.mtime,
      });
    }

    // 同一天多篇：日期新的在前，同一天里序号小的在前
    items.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.seq - b.seq));
    stamps.sort();
    const hash = crypto.createHash('sha1').update(stamps.join('|')).digest('hex');
    return { items, conflicts, hash };
  }

  read(id) {
    this.requireKey();
    const p = parseEntryId(id);
    if (!p) throw new VaultError('BAD_DATE', '日记编号不对（应为 2026-12-01 或 2026-12-01-2）');
    const file = this.entryFile(p.id);
    if (!fs.existsSync(file)) {
      return { id: p.id, date: p.date, seq: p.seq, exists: false, mood: '', weather: '', time: '', tags: [], body: '', mtime: 0 };
    }
    const loaded = this.load(file, p.id);
    if (loaded.broken) throw new VaultError('BROKEN_ENTRY', '这一篇的文件解不开（可能被别的工具改过）');
    return {
      id: p.id,
      date: p.date,
      seq: p.seq,
      exists: true,
      mood: loaded.meta.mood || '',
      weather: loaded.meta.weather || '',
      time: loaded.meta.time || '',
      tags: loaded.meta.tags || [],
      body: loaded.body,
      mtime: loaded.mtime,
    };
  }

  write(id, data, baseMtime) {
    this.requireKey();
    const p = parseEntryId(id);
    if (!p) throw new VaultError('BAD_DATE', '日记编号不对（应为 2026-12-01 或 2026-12-01-2）');
    const file = this.entryFile(p.id);
    if (fs.existsSync(file) && baseMtime) {
      const current = fs.statSync(file).mtimeMs;
      if (Math.abs(current - Number(baseMtime)) > 2) {
        throw new VaultError('CONFLICT', '这一篇在别处被改过，先载入最新版本');
      }
    }
    const plaintext = model.serializeEntry(p.date, data);
    const mtime = this.encryptToFile(file, plaintext);
    const loaded = this.cache.get(file);
    if (loaded) loaded.mtime = -1; // 让下一次读取重新解密
    return { ok: true, mtime };
  }

  remove(id) {
    this.requireKey();
    const p = parseEntryId(id);
    if (!p) throw new VaultError('BAD_DATE', '日记编号不对（应为 2026-12-01 或 2026-12-01-2）');
    const file = this.entryFile(p.id);
    if (!fs.existsSync(file)) return { ok: true };
    const trash = path.join(this.metaDir, 'trash');
    fs.mkdirSync(trash, { recursive: true });
    fs.renameSync(file, path.join(trash, `${Date.now()}-${path.basename(file)}`));
    this.cache.delete(file);
    return { ok: true };
  }

  /** 同一天下一篇的编号（新建按钮用）：2026-12-01 → 2026-12-01-2 */
  nextIdFor(date) {
    this.requireKey();
    if (!model.isDateString(date)) throw new VaultError('BAD_DATE', '日期格式不对');
    const exist = new Set();
    for (const file of this.walk()) {
      const p = entryIdFromFile(path.basename(file));
      if (p && p.date === date) exist.add(p.seq);
    }
    let seq = 1;
    while (exist.has(seq)) seq++;
    return seq === 1 ? date : `${date}-${seq}`;
  }

  search(query) {
    this.requireKey();
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const hits = [];
    for (const file of this.walk()) {
      const p = entryIdFromFile(path.basename(file));
      if (!p) continue;
      const loaded = this.load(file, p.id);
      if (loaded.broken) continue;
      const hay = (loaded.body + ' ' + (loaded.meta.tags || []).join(' ')).toLowerCase();
      if (hay.indexOf(q) === -1) continue;
      const plain = loaded.plain;
      const at = plain.toLowerCase().indexOf(q);
      const snippet =
        at === -1
          ? plain.slice(0, 60)
          : plain.slice(Math.max(0, at - 24), Math.min(plain.length, at + q.length + 36));
      hits.push({ id: p.id, date: p.date, seq: p.seq, snippet, tags: loaded.meta.tags || [] });
    }
    hits.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.seq - b.seq));
    return hits.slice(0, 60);
  }

  /** 批量维护用：一次取出所有能解开的日记（含正文和完整 frontmatter） */
  readAll() {
    this.requireKey();
    const out = [];
    for (const file of this.walk()) {
      const p = entryIdFromFile(path.basename(file));
      if (!p) continue;
      const loaded = this.load(file, p.id);
      if (loaded.broken) continue;
      out.push({ id: p.id, date: p.date, seq: p.seq, meta: loaded.meta, body: loaded.body, mtime: loaded.mtime });
    }
    out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.seq - b.seq));
    return out;
  }

  /** 批量改动前的保险：把现有密文整份复制到 .daybook/backup-<标签>-<时间戳>/ */
  backupAll(label = 'tidy') {
    this.requireKey();
    const stamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
    const dest = path.join(this.metaDir, `backup-${label}-${stamp}`);
    fs.mkdirSync(dest, { recursive: true });
    let count = 0;
    for (const file of this.walk()) {
      const keep = path.join(dest, path.relative(this.dir, file));
      fs.mkdirSync(path.dirname(keep), { recursive: true });
      fs.copyFileSync(file, keep);
      count++;
    }
    return { dir: dest, count };
  }

  /** 导出明文 Markdown：给备份 / 迁移用，输出目录不放在仓库里。
   *  正文里的图片一并解密成 assets/ 下的真文件，链接改成相对路径，
   *  这样导出的文件夹拿到别处（Typora、VSCode、Obsidian）也能看到图。 */
  exportPlaintext(destDir) {
    this.requireKey();
    const dest = path.resolve(destDir);
    let count = 0;
    let assets = 0;

    const assetNames = [];
    if (fs.existsSync(this.assetsDir)) {
      for (const f of fs.readdirSync(this.assetsDir)) {
        if (f.endsWith('.enc')) assetNames.push(f.slice(0, -4));
      }
    }
    if (assetNames.length) {
      fs.mkdirSync(path.join(dest, 'assets'), { recursive: true });
      for (const name of assetNames) {
        try {
          const buf = this.readAsset(name);
          fs.writeFileSync(path.join(dest, 'assets', name), buf);
          assets++;
        } catch {
          /* 单张解不开就跳过，别让整次导出失败 */
        }
      }
    }

    // /api/asset?name=xxx.png → ../assets/xxx.png（{width=} 这类后缀原样保留）
    const relinkAssets = (text) =>
      text.replace(/\(\/api\/asset\?name=([A-Za-z0-9._-]+)[^)]*\)/g, (_m, name) => `(../assets/${name})`);

    for (const file of this.walk()) {
      const p = entryIdFromFile(path.basename(file));
      if (!p) continue;
      const loaded = this.load(file, p.id);
      if (loaded.broken) continue;
      const target = path.join(dest, p.year, p.id + '.md');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const text = loaded.body
        ? relinkAssets(model.serializeEntry(p.date, { ...loaded.meta, body: loaded.body }))
        : '';
      fs.writeFileSync(target, text, 'utf8');
      count++;
    }
    return { dir: dest, count, assets };
  }

  /* ---------------------------- 图片附件 ---------------------------- */

  get assetsDir() {
    return path.join(this.metaDir, 'assets');
  }

  /** 存一张图片，返回可写进 Markdown 的名字（加密后落盘，磁盘上只有密文） */
  writeAsset(buf, ext = 'png') {
    this.requireKey();
    const safeExt = String(ext).toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const name = `${hash}.${safeExt}`;
    fs.mkdirSync(this.assetsDir, { recursive: true });
    fs.writeFileSync(path.join(this.assetsDir, name + '.enc'), sealBuffer(buf, this.masterKey));
    return { name, bytes: buf.length };
  }

  readAsset(name) {
    this.requireKey();
    const safe = String(name).replace(/[^A-Za-z0-9._-]/g, '');
    if (!safe || safe.includes('..')) throw new VaultError('BAD_ASSET', '图片名不合法');
    const file = path.join(this.assetsDir, safe + '.enc');
    if (!fs.existsSync(file)) throw new VaultError('NO_ASSET', '这张图片不在了');
    return openBuffer(fs.readFileSync(file), this.masterKey);
  }

  /** 首次设置密码时，把仓库里原有的明文 .md 加密并归档原件 */
  importPlaintext() {
    const archive = path.join(this.metaDir, 'plaintext-archive', String(Date.now()));
    let count = 0;
    const walk = (dir) => {
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name.startsWith('.')) continue;
          walk(full);
        } else if (/^\d{4}-\d{2}-\d{2}(?:-\d+)?\.md$/.test(ent.name)) {
          const id = ent.name.replace(/\.md$/, '');
          const p = parseEntryId(id);
          if (!p) continue;
          const raw = fs.readFileSync(full, 'utf8');
          this.encryptToFile(this.entryFile(p.id), raw);
          const keep = path.join(archive, path.relative(this.dir, full));
          fs.mkdirSync(path.dirname(keep), { recursive: true });
          fs.renameSync(full, keep);
          count++;
        }
      }
    };
    walk(this.dir);
    return count;
  }
}

module.exports = { EncryptedVault, VaultError };

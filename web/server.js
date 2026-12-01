'use strict';
/* Daybook 网页版服务器：零依赖，只用 Node 内置模块
   浏览器负责界面，这里负责加密读写 + 会话 + 静态文件 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const { EncryptedVault, VaultError } = require('../lib/vault');
const tidy = require('../lib/tidy');

const PUBLIC_DIR = path.join(__dirname, 'public');
const VAULT_DIR = process.env.DAYBOOK_VAULT
  ? path.resolve(process.env.DAYBOOK_VAULT)
  : path.join(os.homedir(), 'Documents', 'DiaryVault');
const WANT_LAN = process.argv.includes('--lan') || process.env.DAYBOOK_HOST === '0.0.0.0';
const HOST = WANT_LAN ? '0.0.0.0' : '127.0.0.1';
const START_PORT = Number(process.env.PORT || 7788);
const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;

const vault = new EncryptedVault(VAULT_DIR);
const sessions = new Map(); // token -> lastSeen
const failures = new Map(); // ip -> { count, blockedUntil }

/* ------------------------------ 小工具 ------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new VaultError('TOO_LARGE', '请求体太大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new VaultError('BAD_JSON', '请求格式不对'));
      }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  return req.socket.remoteAddress || 'unknown';
}

function sessionToken(req) {
  const token = parseCookies(req).daybook_session;
  if (!token) return null;
  const last = sessions.get(token);
  if (!last) return null;
  if (Date.now() - last > SESSION_IDLE_MS) {
    sessions.delete(token);
    return null;
  }
  sessions.set(token, Date.now());
  return token;
}

function requireSession(req, res) {
  const token = sessionToken(req);
  if (!token || !vault.isUnlocked()) {
    sendJson(res, 401, { error: 'LOCKED', message: '需要先解锁' });
    return null;
  }
  return token;
}

/* ------------------------------ 静态文件 ------------------------------ */

function serveStatic(req, res, urlPath) {
  // 排版 / 整理引擎与 Node 端共用同一份源码，直接从这里给浏览器
  if (urlPath === '/tidy.js') {
    return fs.readFile(path.join(__dirname, '..', 'lib', 'tidy.js'), (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...SECURITY_HEADERS,
      });
      res.end(data);
    });
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== path.join(PUBLIC_DIR, 'index.html')) {
    return sendJson(res, 403, { error: 'FORBIDDEN', message: '不允许的路径' });
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS,
    });
    res.end(data);
  });
}

/* ------------------------------ 路由 ------------------------------ */

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/api\//, '');

  // ---- 不需要登录 ----
  if (route === 'status' && req.method === 'GET') {
    return sendJson(res, 200, {
      initialized: vault.isInitialized(),
      unlocked: !!sessionToken(req) && vault.isUnlocked(),
      lan: WANT_LAN,
    });
  }

  if (route === 'setup' && req.method === 'POST') {
    if (vault.isInitialized()) {
      return sendJson(res, 400, { error: 'ALREADY_INITIALIZED', message: '这个文件夹已经设置过密码' });
    }
    const body = await readBody(req);
    const imported = vault.setup(body.password);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, Date.now());
    return sendJson(res, 200, { ok: true, imported, vault: VAULT_DIR }, {
      'Set-Cookie': `daybook_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_IDLE_MS / 1000}`,
    });
  }

  if (route === 'unlock' && req.method === 'POST') {
    const ip = clientIp(req);
    const st = failures.get(ip);
    if (st && st.blockedUntil && Date.now() < st.blockedUntil) {
      const wait = Math.ceil((st.blockedUntil - Date.now()) / 1000);
      return sendJson(res, 429, { error: 'TOO_MANY', message: `试错次数过多，请 ${wait} 秒后再试` });
    }
    const body = await readBody(req);
    try {
      vault.unlock(body.password);
      failures.delete(ip);
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, Date.now());
      return sendJson(res, 200, { ok: true, vault: VAULT_DIR }, {
        'Set-Cookie': `daybook_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_IDLE_MS / 1000}`,
      });
    } catch (err) {
      const rec = failures.get(ip) || { count: 0, blockedUntil: 0 };
      rec.count += 1;
      if (rec.count >= 5) {
        rec.count = 0;
        rec.blockedUntil = Date.now() + 30 * 1000;
      }
      failures.set(ip, rec);
      throw err;
    }
  }

  // ---- 需要登录 ----
  const token = requireSession(req, res);
  if (!token) {
    await readBody(req).catch(() => {});
    return undefined;
  }

  if (route === 'lock' && req.method === 'POST') {
    sessions.delete(token);
    vault.lock();
    return sendJson(res, 200, { ok: true }, {
      'Set-Cookie': 'daybook_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
    });
  }

  if (route === 'list' && req.method === 'GET') {
    return sendJson(res, 200, { ...vault.list(), vault: VAULT_DIR });
  }

  if (route === 'entry' && req.method === 'GET') {
    const date = url.searchParams.get('date') || '';
    return sendJson(res, 200, vault.read(date));
  }

  // 同一天新起一篇：算出下一个没被占用的编号
  if (route === 'nextid' && req.method === 'GET') {
    const date = url.searchParams.get('date') || '';
    return sendJson(res, 200, { id: vault.nextIdFor(date) });
  }

  if (route === 'entry' && req.method === 'POST') {
    const body = await readBody(req);
    const mtime = vault.write(body.date, body, body.baseMtime);
    return sendJson(res, 200, mtime);
  }

  if (route === 'entry' && req.method === 'DELETE') {
    const date = url.searchParams.get('date') || '';
    return sendJson(res, 200, vault.remove(date));
  }

  if (route === 'search' && req.method === 'GET') {
    return sendJson(res, 200, { hits: vault.search(url.searchParams.get('q') || '') });
  }

  /* ------------------------------ 图片附件 ------------------------------ */

  if (route === 'asset' && req.method === 'POST') {
    const body = await readBody(req, 24 * 1024 * 1024);
    const data = String(body.data || '');
    const m = data.match(/^data:image\/([a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (!m) return sendJson(res, 400, { error: 'BAD_IMAGE', message: '图片格式不认识' });
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length) return sendJson(res, 400, { error: 'BAD_IMAGE', message: '图片是空的' });
    if (buf.length > 20 * 1024 * 1024) {
      return sendJson(res, 400, { error: 'TOO_LARGE', message: '图片太大（上限 20MB）' });
    }
    const mime = m[1].toLowerCase();
    if (mime.includes('svg')) {
      return sendJson(res, 400, { error: 'BAD_IMAGE', message: 'SVG 不支持，换成 png 或 jpg 再贴' });
    }
    const ext = mime.replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png';
    const saved = vault.writeAsset(buf, ext);
    return sendJson(res, 200, {
      ok: true,
      name: saved.name,
      bytes: saved.bytes,
      url: `/api/asset?name=${encodeURIComponent(saved.name)}`,
    });
  }

  if (route === 'asset' && req.method === 'GET') {
    const name = url.searchParams.get('name') || '';
    const buf = vault.readAsset(name);
    const ext = (name.split('.').pop() || '').toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME['.' + ext] || 'application/octet-stream',
      'Content-Length': buf.length,
      'Cache-Control': 'private, max-age=31536000, immutable',
      ...SECURITY_HEADERS,
    });
    return res.end(buf);
  }

  /* ------------------------------ 整理工具箱 ------------------------------ */

  if (route === 'tidy' && req.method === 'POST') {
    const body = await readBody(req);
    const action = String(body.action || '');
    const entries = vault.readAll();

    if (action === 'timestamps') {
      const candidates = [];
      for (const e of entries) {
        if (e.meta.time) continue;
        const found = tidy.findTime(e.body);
        if (!found) continue;
        candidates.push({ date: e.date, time: found.time, raw: found.raw, line: found.line + 1 });
      }
      return sendJson(res, 200, { ok: true, total: entries.length, candidates });
    }

    if (action === 'duplicates') {
      const candidates = [];
      for (const e of entries) {
        const hit = tidy.detectRepeat(e.body);
        if (!hit) continue;
        candidates.push({
          date: e.date,
          chars: hit.chars,
          ratio: Math.round(hit.ratio * 100),
          firstLine: hit.firstLine,
          secondLine: hit.secondLine,
          preview: hit.preview,
        });
      }
      return sendJson(res, 200, { ok: true, total: entries.length, candidates });
    }

    if (action === 'timestamps-apply') {
      const only = Array.isArray(body.dates) ? new Set(body.dates) : null;
      const backup = vault.backupAll('timestamps');
      let updated = 0;
      for (const e of entries) {
        if (e.meta.time) continue;
        if (only && !only.has(e.date)) continue;
        const found = tidy.findTime(e.body);
        if (!found) continue;
        vault.write(e.date, { ...e.meta, time: found.time, body: e.body }, 0);
        updated++;
      }
      return sendJson(res, 200, { ok: true, updated, backup: backup.dir });
    }

    if (action === 'duplicates-apply') {
      const only = Array.isArray(body.dates) ? body.dates : null;
      const backup = vault.backupAll('dedupe');
      let updated = 0;
      let saved = 0;
      for (const e of entries) {
        if (only && !only.includes(e.date)) continue;
        const hit = tidy.detectRepeat(e.body);
        if (!hit) continue;
        const next = tidy.removeRepeat(e.body, hit);
        if (next.trim() === e.body.trim()) continue;
        vault.write(e.date, { ...e.meta, body: next }, 0);
        updated++;
        saved += hit.chars;
      }
      return sendJson(res, 200, { ok: true, updated, saved, backup: backup.dir });
    }

    return sendJson(res, 400, { error: 'BAD_ACTION', message: '不认识的整理动作' });
  }

  if (route === 'password' && req.method === 'POST') {
    const body = await readBody(req);
    vault.changePassword(body.oldPassword, body.newPassword);
    return sendJson(res, 200, { ok: true });
  }

  if (route === 'import' && req.method === 'POST') {
    const body = await readBody(req);
    const { importFromDir } = require('../lib/import-md');
    try {
      const result = importFromDir(String(body.dir || '').trim(), vault, {
        merge: !!body.merge,
        dryRun: !!body.dryRun,
      });
      return sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      if (err instanceof VaultError) throw err;
      return sendJson(res, 400, { error: 'IMPORT_FAILED', message: err.message });
    }
  }

  if (route === 'export' && req.method === 'POST') {
    const stamp = new Date()
      .toISOString()
      .replace(/[^0-9]/g, '')
      .slice(0, 12);
    const dest = path.join(os.homedir(), 'Documents', `Daybook-export-${stamp}`);
    const result = vault.exportPlaintext(dest);
    return sendJson(res, 200, result);
  }

  return sendJson(res, 404, { error: 'NOT_FOUND', message: '没有这个接口' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'METHOD', message: '不支持的方法' });
    }
    if (url.pathname === '/favicon.ico') {
      // 空的图标，省掉浏览器每次的 404 报错
      res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (err) {
    if (err instanceof VaultError) {
      const status = err.code === 'LOCKED' ? 401 : err.code === 'CONFLICT' ? 409 : err.code === 'BAD_PASSWORD' ? 401 : 400;
      sendJson(res, status, { error: err.code, message: err.message });
      return;
    }
    console.error('[daybook]', err);
    sendJson(res, 500, { error: 'INTERNAL', message: '服务器出错了，看终端里的日志' });
  }
});

/* 打开浏览器：一次双击就把页面弹出来 */
function openBrowser(url) {
  if (process.env.DAYBOOK_NO_OPEN === '1') return;
  const { exec } = require('child_process');
  const cmd =
    process.platform === 'darwin'
      ? `open "${url}"`
      : process.platform === 'win32'
        ? `cmd /c start "" "${url}"`
        : `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) console.log(`  自动打开浏览器失败，手动访问：${url}`);
  });
}

/* 已经有一个 Daybook 在跑？直接开页面，不再起第二个实例 */
function probeExisting(port, cb) {
  const req = http.get(
    { host: '127.0.0.1', port, path: '/api/status', timeout: 400 },
    (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        try {
          const data = JSON.parse(raw);
          cb(!!(data && typeof data.initialized === 'boolean' && typeof data.unlocked === 'boolean'));
        } catch {
          cb(false);
        }
      });
    }
  );
  req.on('timeout', () => {
    req.destroy();
    cb(false);
  });
  req.on('error', () => cb(false));
}

function findRunning(from, attemptsLeft, cb) {
  if (attemptsLeft <= 0) return cb(null);
  probeExisting(from, (hit) => {
    if (hit) cb(from);
    else findRunning(from + 1, attemptsLeft - 1, cb);
  });
}

function listen(port, attemptsLeft = 10) {
  const onError = (err) => {
    server.removeListener('error', onError);
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listen(port + 1, attemptsLeft - 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  };
  server.on('error', onError);
  server.listen(port, HOST, () => {
    server.removeListener('error', onError);
    const shown = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
    const url = `http://${shown}:${port}`;
    console.log('');
    console.log('  Daybook 已启动');
    console.log(`  地址：${url}`);
    console.log(`  日记文件夹：${VAULT_DIR}`);
    if (HOST === '0.0.0.0') {
      for (const addrs of Object.values(os.networkInterfaces())) {
        for (const a of addrs || []) {
          if (a.family === 'IPv4' && !a.internal) console.log(`  局域网地址：http://${a.address}:${port}`);
        }
      }
    }
    console.log('  按 Ctrl+C 停止');
    console.log('');
    openBrowser(url);
  });
}

// 先看看是不是已经开着，省得开第二个实例、弹两个标签页
// 想故意跑第二个（比如另一个仓库、测试），设 DAYBOOK_NO_PROBE=1
if (process.env.DAYBOOK_NO_PROBE === '1') {
  listen(START_PORT);
} else {
  findRunning(START_PORT, 10, (running) => {
    if (running) {
      const url = `http://127.0.0.1:${running}`;
      console.log(`  Daybook 已经在 ${url} 运行，直接打开页面。`);
      openBrowser(url);
      setTimeout(() => process.exit(0), 600);
      return;
    }
    listen(START_PORT);
  });
}

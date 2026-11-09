'use strict';

const $ = (id) => document.getElementById(id);

const els = {
  gate: $('gate'),
  gateSub: $('gateSub'),
  setupForm: $('setupForm'),
  setupPass: $('setupPass'),
  setupPass2: $('setupPass2'),
  setupErr: $('setupErr'),
  unlockForm: $('unlockForm'),
  unlockPass: $('unlockPass'),
  unlockErr: $('unlockErr'),
  app: $('app'),
  search: $('search'),
  stats: $('stats'),
  list: $('entryList'),
  title: $('entryTitle'),
  sub: $('entrySub'),
  mood: $('mood'),
  weather: $('weather'),
  tags: $('tags'),
  editor: $('editor'),
  preview: $('previewPane'),
  wordCount: $('wordCount'),
  saveState: $('saveState'),
  btnToday: $('btnToday'),
  btnPreview: $('btnPreview'),
  btnTheme: $('btnTheme'),
  btnExport: $('btnExport'),
  btnLock: $('btnLock'),
  btnPassword: $('btnPassword'),
  btnDelete: $('btnDelete'),
  banner: $('banner'),
  bannerText: $('bannerText'),
  bannerAction: $('bannerAction'),
  pwModal: $('pwModal'),
  pwOld: $('pwOld'),
  pwNew: $('pwNew'),
  pwErr: $('pwErr'),
  pwCancel: $('pwCancel'),
  pwSave: $('pwSave'),
  btnImport: $('btnImport'),
  importModal: $('importModal'),
  importDir: $('importDir'),
  importMerge: $('importMerge'),
  importErr: $('importErr'),
  importHint: $('importHint'),
  importCancel: $('importCancel'),
  importRun: $('importRun'),
};

const state = {
  entries: [],
  current: null,
  dirty: false,
  previewOn: false,
  saveTimer: null,
  saving: false,
  lastSavedAt: null,
  fileMtime: 0,
  hash: '',
  searchQuery: '',
  searchResults: null,
  bannerAction: null,
  polling: null,
  fold: loadFold(),
};

const nowYear = String(new Date().getFullYear());
const nowMonth = `${nowYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
const foldKey = (kind, id) => `${kind}:${id}`;

function loadFold() {
  try {
    return JSON.parse(localStorage.getItem('daybook.fold') || '{}');
  } catch {
    return {};
  }
}

function saveFold() {
  try {
    localStorage.setItem('daybook.fold', JSON.stringify(state.fold));
  } catch {
    /* 忽略 */
  }
}

/** 用户手动开关过就用他的选择，否则按默认：当年展开、当年当月展开，其余折叠 */
function isOpen(kind, id) {
  const key = foldKey(kind, id);
  if (key in state.fold) return !!state.fold[key];
  if (kind === 'year') return id === nowYear;
  if (kind === 'month') return id === nowMonth;
  return false;
}

function toggleFold(kind, id) {
  state.fold[foldKey(kind, id)] = !isOpen(kind, id);
  saveFold();
  renderList();
}

/** 打开某天时，把它所在的年、月都展开，不然左栏看不见它 */
function revealDate(date) {
  const year = date.slice(0, 4);
  const month = date.slice(0, 7);
  if (!isOpen('year', year)) state.fold[foldKey('year', year)] = true;
  if (!isOpen('month', month)) state.fold[foldKey('month', month)] = true;
  saveFold();
}

/* ------------------------------ 请求 ------------------------------ */

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.status === 401 && path !== '/api/unlock' && path !== '/api/setup') {
    toGate('unlock', '登录状态已过期，重新解锁一下。');
    const err = new Error('LOCKED');
    err.code = 'LOCKED';
    throw err;
  }
  if (!res.ok) {
    const err = new Error((data && data.message) || '请求失败');
    err.code = data && data.error;
    throw err;
  }
  return data;
}

/* ------------------------------ 日期 ------------------------------ */

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEK_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
const asDate = (ds) => new Date(ds + 'T00:00:00');
const fmtTitle = (ds) => {
  const d = asDate(ds);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};
const monthLabel = (ds) => {
  const d = asDate(ds);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
};
function relLabel(ds) {
  if (ds === todayStr()) return '今天';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (ds === toDateStr(y)) return '昨天';
  return '';
}

/* ------------------------------ 渲染 ------------------------------ */

const parseTags = (str) =>
  String(str || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);

function highlight(text, q) {
  const safe = MD.esc(text);
  if (!q) return safe;
  const needle = MD.esc(q);
  try {
    return safe.replace(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => `<mark>${m}</mark>`);
  } catch {
    return safe;
  }
}

function entryRow(item, opts = {}) {
  const d = asDate(item.date);
  const pills = [];
  if (item.mood) pills.push(`<span class="pill">${MD.esc(item.mood)}</span>`);
  if (item.tags && item.tags.length) pills.push(`<span class="pill">#${MD.esc(item.tags[0])}</span>`);
  const text = item.snippet || item.preview || '';
  const body = text ? highlight(text, opts.q || '') : `<span style="opacity:.55">空白</span>`;
  const words = item.words ? `${item.words} 字` : '';
  return `<button class="entry ${item.date === state.current ? 'is-active' : ''}" data-date="${item.date}">
    <div class="entry-day">${d.getDate()}<small>${WEEK_SHORT[d.getDay()]}</small></div>
    <div class="entry-body">
      <div class="entry-line">${pills.join('')}${words ? `<span style="margin-left:auto;font-size:10.5px;color:var(--ink-faint);font-weight:400">${words}</span>` : ''}</div>
      <div class="entry-preview">${body}</div>
    </div>
  </button>`;
}

function renderList() {
  const scrollTop = els.list.scrollTop;
  const q = state.searchQuery;

  // 搜索结果保持平铺：找东西时不该被折叠挡住
  if (state.searchResults !== null) {
    const items = state.searchResults;
    if (!items.length) {
      els.list.innerHTML = `<div class="empty-list">没有找到包含「${MD.esc(q)}」的日记。</div>`;
      els.list.scrollTop = scrollTop;
      return;
    }
    els.list.innerHTML =
      `<div class="month-head">搜索结果 · ${items.length} 篇</div>` + items.map((i) => entryRow(i, { q })).join('');
    els.list.scrollTop = scrollTop;
    return;
  }

  const items = state.entries;
  if (!items.length) {
    els.list.innerHTML = `<div class="empty-list">还没有日记。<br>点右上角「今天」开始写第一篇。</div>`;
    els.list.scrollTop = scrollTop;
    return;
  }

  // 按 年 → 月 分组（entries 已按日期倒序）
  const years = new Map();
  for (const item of items) {
    const y = item.date.slice(0, 4);
    const m = item.date.slice(0, 7);
    if (!years.has(y)) years.set(y, new Map());
    const months = years.get(y);
    if (!months.has(m)) months.set(m, []);
    months.get(m).push(item);
  }

  let html = '';
  for (const [year, months] of years) {
    const yearCount = [...months.values()].reduce((n, arr) => n + arr.length, 0);
    const yOpen = isOpen('year', year);
    html += `<button class="group-head is-year ${yOpen ? 'is-open' : ''}" data-fold-kind="year" data-fold-id="${year}">
      <span class="caret"></span><span class="group-title">${year} 年</span><span class="group-count">${yearCount}</span>
    </button>`;
    if (!yOpen) continue;

    for (const [month, list] of months) {
      const mOpen = isOpen('month', month);
      html += `<button class="group-head is-month ${mOpen ? 'is-open' : ''}" data-fold-kind="month" data-fold-id="${month}">
        <span class="caret"></span><span class="group-title">${Number(month.slice(5))} 月</span><span class="group-count">${list.length}</span>
      </button>`;
      if (!mOpen) continue;
      html += `<div class="group-body">${list.map((i) => entryRow(i, { q })).join('')}</div>`;
    }
  }
  els.list.innerHTML = html;
  els.list.scrollTop = scrollTop;
}

function renderStats() {
  const set = new Set(state.entries.map((e) => e.date));
  let streak = 0;
  const cur = new Date();
  if (!set.has(toDateStr(cur))) cur.setDate(cur.getDate() - 1);
  while (set.has(toDateStr(cur))) {
    streak++;
    cur.setDate(cur.getDate() - 1);
  }
  const now = new Date();
  const monthCount = state.entries.filter((e) => {
    const d = asDate(e.date);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  els.stats.innerHTML = `<span>共 <b>${state.entries.length}</b> 篇</span>
    <span>连续 <b>${streak}</b> 天</span>
    <span>本月 <b>${monthCount}</b> 篇</span>`;
}

function countWords(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latin;
}

function updateWordCount() {
  els.wordCount.textContent = `${countWords(els.editor.value)} 字`;
}

function updatePreview() {
  if (!state.previewOn) return;
  const src = els.editor.value.trim();
  els.preview.innerHTML = src ? MD.render(src) : `<div class="preview-empty">预览区。左边写下内容，这里会实时排好版。</div>`;
}

function setSaveState(kind) {
  const node = els.saveState;
  node.classList.remove('is-dirty', 'is-saving', 'is-error');
  if (kind === 'dirty') {
    node.classList.add('is-dirty');
    node.textContent = '未保存';
  } else if (kind === 'saving') {
    node.classList.add('is-saving');
    node.textContent = '保存中…';
  } else if (kind === 'error') {
    node.classList.add('is-error');
    node.textContent = '保存失败';
  } else {
    const t = state.lastSavedAt || new Date();
    node.textContent = `已保存 · ${pad(t.getHours())}:${pad(t.getMinutes())}`;
  }
}

function showBanner(text, actionLabel, action) {
  els.bannerText.textContent = text;
  state.bannerAction = action || null;
  if (actionLabel && action) {
    els.bannerAction.textContent = actionLabel;
    els.bannerAction.hidden = false;
  } else {
    els.bannerAction.hidden = true;
  }
  els.banner.hidden = false;
}

const hideBanner = () => {
  els.banner.hidden = true;
  state.bannerAction = null;
};

/* ------------------------------ 数据流 ------------------------------ */

function applyEntry(entry) {
  els.mood.value = entry.mood || '';
  els.weather.value = entry.weather || '';
  els.tags.value = (entry.tags || []).join(', ');
  els.editor.value = entry.body || '';
  state.fileMtime = entry.mtime;
  state.dirty = false;
  updateWordCount();
  updatePreview();
  setSaveState('idle');
}

async function loadList({ silent = false } = {}) {
  const data = await api('/api/list');
  state.entries = data.items;
  state.hash = data.hash;
  renderStats();
  if (!state.searchResults) renderList();

  if (data.conflicts && data.conflicts.length) {
    showBanner(`发现 ${data.conflicts.length} 个异常文件（同步冲突或解不开），需要你手动处理。`, null, null);
  } else if (!silent) {
    hideBanner();
  }
  return data;
}

async function openEntry(date, { force = false } = {}) {
  if (state.dirty && !force) await saveNow();
  const entry = await api(`/api/entry?date=${encodeURIComponent(date)}`);
  state.current = date;
  revealDate(date);
  hideBanner();
  els.title.textContent = fmtTitle(date);
  const rel = relLabel(date);
  els.sub.textContent = `${WEEK[asDate(date).getDay()]}${rel ? ' · ' + rel : ''} · ${date}.md.enc`;
  applyEntry(entry);
  renderList();
  if (!entry.exists) els.editor.focus();
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveNow(), 700);
}

async function saveNow() {
  clearTimeout(state.saveTimer);
  if (!state.current || !state.dirty || state.saving) return;

  const payload = {
    date: state.current,
    mood: els.mood.value,
    weather: els.weather.value,
    tags: parseTags(els.tags.value),
    body: els.editor.value,
    baseMtime: state.fileMtime || 0,
  };
  const hasContent = payload.body.trim() || payload.mood || payload.weather || payload.tags.length;
  if (!hasContent && !state.fileMtime) {
    state.dirty = false;
    setSaveState('idle');
    return;
  }

  state.saving = true;
  setSaveState('saving');
  try {
    const res = await api('/api/entry', { method: 'POST', body: JSON.stringify(payload) });
    state.fileMtime = res.mtime;
    state.dirty = false;
    state.lastSavedAt = new Date();
    setSaveState('idle');
    await loadList({ silent: true });
  } catch (err) {
    state.saving = false;
    if (err.code === 'CONFLICT') {
      setSaveState('dirty');
      showBanner('这一天在另一台电脑上被改过，你这次改动没有保存。', '载入最新版本', async () => {
        await openEntry(state.current, { force: true });
      });
      return;
    }
    if (err.code === 'LOCKED') return;
    setSaveState('error');
    showBanner('保存失败：' + err.message);
    return;
  } finally {
    state.saving = false;
  }
}

/* ------------------------------ 轮询外部改动 ------------------------------ */

function startPolling() {
  stopPolling();
  state.polling = setInterval(async () => {
    if (state.saving) return;
    try {
      const data = await api('/api/list');
      if (data.hash === state.hash) return;
      state.hash = data.hash;
      state.entries = data.items;
      renderStats();
      if (!state.searchResults) renderList();

      if (state.current) {
        const item = data.items.find((i) => i.date === state.current);
        const remoteMtime = item ? item.mtime : 0;
        if (remoteMtime !== state.fileMtime) {
          if (state.dirty) {
            showBanner('这一天的内容在别处被改过了，但你正在写。', '载入最新版本', async () => {
              await openEntry(state.current, { force: true });
            });
          } else {
            await openEntry(state.current, { force: true });
          }
        }
      }
    } catch {
      /* 断线了就算了，下一次再试 */
    }
  }, 4000);
}

function stopPolling() {
  if (state.polling) clearInterval(state.polling);
  state.polling = null;
}

/* ------------------------------ 登录 / 设置密码 ------------------------------ */

function toGate(mode, message) {
  stopPolling();
  els.app.hidden = true;
  els.gate.hidden = false;
  els.setupForm.hidden = true;
  els.unlockForm.hidden = true;
  els.setupErr.textContent = '';
  els.unlockErr.textContent = '';
  if (mode === 'setup') {
    els.gateSub.textContent = '第一次打开：给日记文件夹设一个密码，内容会以密文落盘。';
    els.setupForm.hidden = false;
    setTimeout(() => els.setupPass.focus(), 50);
  } else {
    els.gateSub.textContent = message || '这个文件夹是加密的，输入密码解锁。';
    els.unlockForm.hidden = false;
    setTimeout(() => els.unlockPass.focus(), 50);
  }
}

async function enterApp(extra) {
  els.gate.hidden = true;
  els.app.hidden = false;
  state.previewOn = localStorage.getItem('daybook.preview') === '1';
  els.btnPreview.classList.toggle('is-on', state.previewOn);
  els.preview.hidden = !state.previewOn;
  els.editor.hidden = state.previewOn;

  await loadList({ silent: true });
  const startAt = state.entries.find((e) => e.date === todayStr()) || state.entries[0];
  await openEntry(startAt ? startAt.date : todayStr());
  startPolling();

  if (extra && extra.imported) {
    showBanner(`已把 ${extra.imported} 篇原有明文日记加密，原件归档在 .daybook/plaintext-archive 里。`);
  }
}

async function boot() {
  const theme = localStorage.getItem('daybook.theme');
  if (theme) document.documentElement.dataset.theme = theme;

  const status = await api('/api/status');
  if (!status.initialized) return toGate('setup');
  if (status.unlocked) return enterApp();
  return toGate('unlock');
}

/* ------------------------------ 事件 ------------------------------ */

function bind() {
  els.setupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.setupErr.textContent = '';
    const p1 = els.setupPass.value;
    const p2 = els.setupPass2.value;
    if (p1.length < 6) return (els.setupErr.textContent = '密码至少 6 位');
    if (p1 !== p2) return (els.setupErr.textContent = '两次输入的密码不一样');
    try {
      const res = await api('/api/setup', { method: 'POST', body: JSON.stringify({ password: p1 }) });
      await enterApp({ imported: res.imported });
    } catch (err) {
      els.setupErr.textContent = err.message;
    }
  });

  els.unlockForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.unlockErr.textContent = '';
    try {
      await api('/api/unlock', { method: 'POST', body: JSON.stringify({ password: els.unlockPass.value }) });
      els.unlockPass.value = '';
      await enterApp();
    } catch (err) {
      els.unlockErr.textContent = err.message;
    }
  });

  const onEdit = () => {
    state.dirty = true;
    setSaveState('dirty');
    updateWordCount();
    updatePreview();
    scheduleSave();
  };

  els.editor.addEventListener('input', onEdit);
  [els.mood, els.weather].forEach((el) => el.addEventListener('change', onEdit));
  els.tags.addEventListener('change', onEdit);

  els.list.addEventListener('click', (e) => {
    const head = e.target.closest('.group-head');
    if (head) {
      toggleFold(head.dataset.foldKind, head.dataset.foldId);
      return;
    }
    const row = e.target.closest('.entry');
    if (row) openEntry(row.dataset.date);
  });

  els.btnToday.addEventListener('click', () => openEntry(todayStr()));

  els.btnPreview.addEventListener('click', () => {
    state.previewOn = !state.previewOn;
    els.btnPreview.classList.toggle('is-on', state.previewOn);
    els.preview.hidden = !state.previewOn;
    els.editor.hidden = state.previewOn;
    updatePreview();
    if (!state.previewOn) els.editor.focus();
    localStorage.setItem('daybook.preview', state.previewOn ? '1' : '0');
  });

  // 导入
  const closeImport = () => {
    els.importModal.hidden = true;
    els.importErr.textContent = '';
    els.importHint.textContent = '';
  };
  els.btnImport.addEventListener('click', () => {
    els.importModal.hidden = false;
    els.importErr.textContent = '';
    els.importHint.textContent = '';
    if (!els.importDir.value) els.importDir.value = localStorage.getItem('daybook.importDir') || '';
    els.importDir.focus();
  });
  els.importCancel.addEventListener('click', closeImport);
  els.importRun.addEventListener('click', async () => {
    const dir = els.importDir.value.trim();
    els.importErr.textContent = '';
    els.importHint.textContent = '';
    if (!dir) return (els.importErr.textContent = '先填文件夹路径');
    els.importRun.disabled = true;
    els.importRun.textContent = '导入中…';
    try {
      if (state.dirty) await saveNow();
      localStorage.setItem('daybook.importDir', dir);
      const res = await api('/api/import', {
        method: 'POST',
        body: JSON.stringify({ dir, merge: els.importMerge.checked }),
      });
      const parts = [];
      parts.push(`扫到 ${res.files} 个 Markdown，识别出 ${res.dates} 天（${res.first} → ${res.last}）`);
      parts.push(`新写入 ${res.imported} 天` + (res.merged ? `，拼接 ${res.merged} 天` : '') + (res.skipped ? `，跳过 ${res.skipped} 天（已存在）` : ''));
      if (res.issues && res.issues.length) parts.push('注意：' + res.issues.join('；'));
      els.importHint.textContent = parts.join('\n');
      await loadList();
      if (res.imported) showBanner(`已导入 ${res.imported} 天日记`);
    } catch (err) {
      els.importErr.textContent = err.message;
    } finally {
      els.importRun.disabled = false;
      els.importRun.textContent = '开始导入';
    }
  });

  els.btnTheme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('daybook.theme', next);
  });

  els.btnLock.addEventListener('click', async () => {
    if (state.dirty) await saveNow();
    stopPolling();
    await api('/api/lock', { method: 'POST' });
    state.current = null;
    state.entries = [];
    toGate('unlock', '已锁定。');
  });

  els.btnExport.addEventListener('click', async () => {
    if (state.dirty) await saveNow();
    try {
      const res = await api('/api/export', { method: 'POST' });
      showBanner(`已导出 ${res.count} 篇明文 Markdown 到 ${res.dir}`, null, null);
    } catch (err) {
      showBanner('导出失败：' + err.message);
    }
  });

  els.btnDelete.addEventListener('click', async () => {
    if (!state.current) return;
    if (!window.confirm(`把这天的日记移到废纸篓？\n${fmtTitle(state.current)}`)) return;
    try {
      await api(`/api/entry?date=${encodeURIComponent(state.current)}`, { method: 'DELETE' });
      state.current = null;
      state.dirty = false;
      await loadList();
      const next = state.entries[0];
      await openEntry(next ? next.date : todayStr());
    } catch (err) {
      showBanner('删除失败：' + err.message);
    }
  });

  els.bannerAction.addEventListener('click', () => {
    if (state.bannerAction) state.bannerAction();
  });

  // 改密码
  const closePw = () => {
    els.pwModal.hidden = true;
    els.pwOld.value = '';
    els.pwNew.value = '';
    els.pwErr.textContent = '';
  };
  els.btnPassword.addEventListener('click', () => {
    els.pwModal.hidden = false;
    els.pwOld.focus();
  });
  els.pwCancel.addEventListener('click', closePw);
  els.pwSave.addEventListener('click', async () => {
    els.pwErr.textContent = '';
    if (els.pwNew.value.length < 6) return (els.pwErr.textContent = '新密码至少 6 位');
    try {
      await api('/api/password', {
        method: 'POST',
        body: JSON.stringify({ oldPassword: els.pwOld.value, newPassword: els.pwNew.value }),
      });
      closePw();
      showBanner('密码已更新，日记文件没有变动。');
    } catch (err) {
      els.pwErr.textContent = err.message;
    }
  });

  // 搜索
  let searchTimer = null;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = els.search.value.trim();
    searchTimer = setTimeout(async () => {
      state.searchQuery = q;
      if (!q) {
        state.searchResults = null;
        return renderList();
      }
      try {
        const res = await api(`/api/search?q=${encodeURIComponent(q)}`);
        state.searchResults = res.hits;
        renderList();
      } catch {
        /* 忽略 */
      }
    }, 240);
  });

  document.addEventListener('keydown', (e) => {
    const meta = e.metaKey || e.ctrlKey;
    if (meta && e.key === 's') {
      e.preventDefault();
      saveNow();
    } else if (meta && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      els.search.focus();
      els.search.select();
    } else if (meta && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openEntry(todayStr());
    }
  });

  window.addEventListener('beforeunload', (e) => {
    if (state.dirty) {
      saveNow();
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

bind();
boot().catch((err) => {
  console.error(err);
  els.gateSub.textContent = '连不上本地服务，确认终端里那个窗口还开着。';
});

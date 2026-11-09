'use strict';

const api = window.daybook;
const $ = (id) => document.getElementById(id);

const els = {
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
  btnVault: $('btnVault'),
  btnTheme: $('btnTheme'),
  btnDelete: $('btnDelete'),
  banner: $('banner'),
  bannerText: $('bannerText'),
  bannerAction: $('bannerAction'),
};

const state = {
  settings: null,
  entries: [],
  current: null,
  dirty: false,
  previewOn: true,
  saveTimer: null,
  saving: false,
  lastSavedAt: null,
  searchQuery: '',
  searchResults: null,
  fileMtime: 0,
  externalPending: null,
  bannerAction: null,
};

/* ---------------------------- date helpers ---------------------------- */

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEK_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const pad = (n) => String(n).padStart(2, '0');
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
const asDate = (ds) => new Date(ds + 'T00:00:00');

function fmtTitle(ds) {
  const d = asDate(ds);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function relLabel(ds) {
  const t = todayStr();
  if (ds === t) return '今天';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (ds === toDateStr(y)) return '昨天';
  return '';
}

function monthLabel(ds) {
  const d = asDate(ds);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`;
}

/* ---------------------------- rendering ---------------------------- */

function parseTags(str) {
  return String(str || '')
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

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
  const body = text
    ? highlight(text, opts.q || '')
    : `<span style="opacity:.55">空白</span>`;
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
  const items = state.searchResults !== null ? state.searchResults : state.entries;
  const q = state.searchQuery;

  if (!items.length) {
    els.list.innerHTML = state.searchResults !== null
      ? `<div class="empty-list">没有找到包含「${MD.esc(q)}」的日记。</div>`
      : `<div class="empty-list">还没有日记。<br>点右上角「今天」开始写第一篇。</div>`;
    els.list.scrollTop = scrollTop;
    return;
  }

  let html = '';
  let lastMonth = '';
  for (const item of items) {
    const m = state.searchResults !== null ? '搜索结果' : monthLabel(item.date);
    if (m !== lastMonth) {
      html += `<div class="month-head">${m}</div>`;
      lastMonth = m;
    }
    html += entryRow(item, { q });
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

function updateWordCount() {
  const n = countWords(els.editor.value);
  els.wordCount.textContent = `${n} 字`;
}

function countWords(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latin;
}

function updatePreview() {
  if (!state.previewOn) return;
  const src = els.editor.value.trim();
  els.preview.innerHTML = src
    ? MD.render(src)
    : `<div class="preview-empty">预览区。左边写下内容，这里会实时排好版。</div>`;
}

function setSaveState(kind, extra) {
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
  if (extra) node.textContent = extra;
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

function hideBanner() {
  els.banner.hidden = true;
  state.bannerAction = null;
}

/* ---------------------------- data flow ---------------------------- */

async function refresh({ external = false } = {}) {
  const data = await api.listEntries();
  state.entries = data.items;
  renderStats();
  if (!state.searchResults) renderList();

  if (data.conflicts.length) {
    showBanner(`发现 ${data.conflicts.length} 个同步冲突文件，需要手动合并其中一份。`, '打开文件夹', async () => {
      await api.revealVault();
    });
  }

  if (external && state.current) {
    const entry = await api.readEntry(state.current);
    if (entry.mtime && entry.mtime !== state.fileMtime) {
      if (state.dirty) {
        state.externalPending = entry;
        showBanner('这台电脑上的文件被同步更新了，但你正在编辑。', '载入新版本', () => {
          applyEntry(state.externalPending);
          state.externalPending = null;
          hideBanner();
        });
      } else {
        applyEntry(entry);
      }
    }
  }
}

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

async function openEntry(date) {
  if (state.current && state.dirty) await saveNow();
  const entry = await api.readEntry(date);
  state.current = date;
  hideBanner();
  els.title.textContent = fmtTitle(date);
  const rel = relLabel(date);
  els.sub.textContent = `${WEEK[asDate(date).getDay()]}${rel ? ' · ' + rel : ''} · ${date}.md`;
  applyEntry(entry);
  renderList();
  if (!entry.exists) {
    els.editor.focus();
  }
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveNow(), 700);
}

async function saveNow() {
  clearTimeout(state.saveTimer);
  if (!state.current || !state.dirty || state.saving) return;

  const payload = {
    mood: els.mood.value,
    weather: els.weather.value,
    tags: parseTags(els.tags.value),
    body: els.editor.value,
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
    const res = await api.writeEntry(state.current, payload);
    state.fileMtime = res.mtime;
    state.dirty = false;
    state.lastSavedAt = new Date();
    setSaveState('idle');
    await refresh();
  } catch (err) {
    setSaveState('error');
    showBanner('写入文件失败：' + (err && err.message ? err.message : '未知错误'));
  } finally {
    state.saving = false;
  }
}

/* ---------------------------- events ---------------------------- */

function bind() {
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
    const row = e.target.closest('.entry');
    if (!row) return;
    openEntry(row.dataset.date);
  });

  els.btnToday.addEventListener('click', () => openEntry(todayStr()));

  els.btnPreview.addEventListener('click', () => {
    state.previewOn = !state.previewOn;
    els.btnPreview.classList.toggle('is-on', state.previewOn);
    els.preview.hidden = !state.previewOn;
    els.editor.hidden = state.previewOn;
    updatePreview();
    if (!state.previewOn) els.editor.focus();
    api.updateSettings({ preview: state.previewOn });
  });

  els.btnVault.addEventListener('click', () => api.revealVault());

  els.btnTheme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    api.updateSettings({ theme: next });
  });

  els.btnDelete.addEventListener('click', async () => {
    if (!state.current) return;
    if (!window.confirm(`确定把这天的日记移到废纸篓？\n${fmtTitle(state.current)}`)) return;
    await api.deleteEntry(state.current);
    state.current = null;
    await refresh();
    if (state.entries.length) await openEntry(state.entries[0].date);
    else await openEntry(todayStr());
  });

  els.bannerAction.addEventListener('click', () => {
    if (state.bannerAction) state.bannerAction();
  });

  let searchTimer = null;
  els.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = els.search.value.trim();
    searchTimer = setTimeout(async () => {
      state.searchQuery = q;
      state.searchResults = q ? await api.search(q) : null;
      renderList();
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

  window.addEventListener('beforeunload', () => {
    if (state.dirty) saveNow();
  });

  api.onVaultChanged(() => {
    refresh({ external: true }).catch(() => {});
  });
}

/* ---------------------------- boot ---------------------------- */

function applyTheme(theme) {
  const resolved =
    theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  document.documentElement.dataset.theme = resolved;
}

(async function boot() {
  state.settings = await api.getSettings();
  applyTheme(state.settings.theme || 'system');
  state.previewOn = state.settings.preview === true;
  els.btnPreview.classList.toggle('is-on', state.previewOn);
  els.preview.hidden = !state.previewOn;
  els.editor.hidden = state.previewOn;

  bind();
  await refresh();

  const startAt = state.entries.find((e) => e.date === todayStr()) || state.entries[0];
  await openEntry(startAt ? startAt.date : todayStr());
})();

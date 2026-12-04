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
  time: $('time'),
  tags: $('tags'),
  editor: $('editor'),
  wordCount: $('wordCount'),
  saveState: $('saveState'),
  btnToday: $('btnToday'),
  btnNew: $('btnNew'),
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
  btnPaper: $('btnPaper'),
  paperPop: $('paperPop'),
  paperSwatches: $('paperSwatches'),
  btnTypeset: $('btnTypeset'),
  typesetPop: $('typesetPop'),
  tsCjkSpace: $('tsCjkSpace'),
  tsPunct: $('tsPunct'),
  tsSpaces: $('tsSpaces'),
  tsHalf: $('tsHalf'),
  tsBlank: $('tsBlank'),
  tsHint: $('tsHint'),
  tsRun: $('tsRun'),
  btnExpandAll: $('btnExpandAll'),
};

const state = {
  entries: [],
  current: null,
  dirty: false,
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

function foldTargets() {
  const years = new Set();
  const months = new Set();
  for (const e of state.entries) {
    years.add(e.date.slice(0, 4));
    months.add(e.date.slice(0, 7));
  }
  return { years: [...years], months: [...months] };
}

function allExpanded() {
  const { years, months } = foldTargets();
  return years.every((y) => isOpen('year', y)) && months.every((m) => isOpen('month', m));
}

/** 一键展开/收起所有年月 */
function expandAll(open) {
  const { years, months } = foldTargets();
  for (const y of years) state.fold[foldKey('year', y)] = open;
  for (const m of months) state.fold[foldKey('month', m)] = open;
  saveFold();
  renderList();
  syncExpandBtn();
}

function syncExpandBtn() {
  if (!els.btnExpandAll) return;
  els.btnExpandAll.textContent = allExpanded() ? '收起全部' : '展开全部';
}

function toggleFold(kind, id) {
  state.fold[foldKey(kind, id)] = !isOpen(kind, id);
  saveFold();
  renderList();
  syncExpandBtn();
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

/** 把用户输入的时间收敛成 24 小时制 HH:MM；认不出来返回 null */
function normalizeTime(raw) {
  const s = String(raw || '').trim().replace(/[：.．。]/g, ':');
  if (!s) return '';
  let m = s.match(/^(\d{1,2})$/);
  if (m) {
    const h = Number(m[1]);
    return h <= 23 ? pad(h) + ':00' : null;
  }
  m = s.match(/^(\d{3,4})$/);
  if (m) {
    const v = m[1].padStart(4, '0');
    const h = Number(v.slice(0, 2));
    const mi = Number(v.slice(2));
    return h <= 23 && mi <= 59 ? `${v.slice(0, 2)}:${v.slice(2)}` : null;
  }
  m = s.match(/^(\d{1,2}):(\d{1,2})$/);
  if (m) {
    const h = Number(m[1]);
    const mi = Number(m[2]);
    return h <= 23 && mi <= 59 ? `${pad(h)}:${pad(mi)}` : null;
  }
  return null;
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
  const id = item.id || item.date;
  const pills = [];
  if (item.seq > 1) pills.push(`<span class="pill is-seq">第${item.seq}篇</span>`);
  if (item.time) pills.push(`<span class="pill is-time">${MD.esc(item.time)}</span>`);
  if (item.mood) pills.push(`<span class="pill">${MD.esc(item.mood)}</span>`);
  if (item.tags && item.tags.length) pills.push(`<span class="pill">#${MD.esc(item.tags[0])}</span>`);
  const text = item.snippet || item.preview || '';
  const body = text ? highlight(text, opts.q || '') : `<span style="opacity:.55">空白</span>`;
  const words = item.words ? `${item.words} 字` : '';
  return `<button class="entry ${id === state.current ? 'is-active' : ''}" data-id="${id}">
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
  syncExpandBtn();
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
  els.wordCount.textContent = `${countWords(getEditorMarkdown())} 字`;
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

/* ------------------------------ 图片 ------------------------------ */

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImageEl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** 大图先缩到最长边 1800，避免动辄十几 MB 塞进密文仓库 */
async function shrinkImage(file) {
  if (file.size <= 1.2 * 1024 * 1024) return fileToDataUrl(file);
  const dataUrl = await fileToDataUrl(file);
  const img = await loadImageEl(dataUrl);
  const max = 1800;
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  if (scale === 1 && file.size <= 4 * 1024 * 1024) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const keepPng = file.type === 'image/png' && canvas.width * canvas.height <= 2400000;
  return canvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.9);
}

/* ---- 块级实时 Markdown 编辑器 ----
   每一段是一个块：平时按 Markdown 渲染好显示（标题大、*加粗*变粗、列表有圆点、图片是真图），
   点进某一块时才露出这一块的源码，写完回车/点到别处就重新排版。 */

const IMG_MD_RE = /!\[([^\]]*)\]\(([^)\s]+)\)(?:\{width=(\d+)\})?/g;
const edState = { editing: null, selectAll: false };
/** 按下去但还没决定是「点一下进编辑」还是「拖一段选文字」 */
let pendingEdit = null;
const PLACEHOLDER =
  '今天发生了什么？\n\n支持 Markdown：# 标题、**加粗**、- 列表、> 引用、`代码`\n\n截图直接 ⌘V 粘贴，就在这儿显示';

function imgMarkdown(node) {
  const w = Number(node.dataset.w) || 0;
  return `![${node.dataset.alt || ''}](${node.dataset.src})${w ? `{width=${w}}` : ''}`;
}

function makeImgNode(alt, src, width) {
  const wrap = document.createElement('span');
  wrap.className = 'ed-img';
  wrap.contentEditable = 'false';
  wrap.dataset.src = src;
  wrap.dataset.alt = alt || '';
  wrap.dataset.w = String(width || 0);
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt || '';
  img.draggable = false;
  if (width) img.style.width = width + 'px';
  const grip = document.createElement('span');
  grip.className = 'ed-img-grip';
  grip.title = '拖动调整宽度';
  wrap.append(img, grip);
  return wrap;
}

/** DOM（块或任意容器）→ Markdown 源码 */
function nodeToMarkdown(root) {
  const walk = (node) => {
    let out = '';
    node.childNodes.forEach((c) => {
      if (c.nodeType === 3) {
        out += c.nodeValue;
        return;
      }
      if (c.nodeName === 'BR') {
        out += '\n';
        return;
      }
      if (c.nodeType !== 1) return;
      if (c.classList && c.classList.contains('ed-img')) {
        out += imgMarkdown(c);
        return;
      }
      const block = c.nodeName === 'DIV' || c.nodeName === 'P';
      if (block && out && !out.endsWith('\n')) out += '\n';
      out += walk(c);
      if (block && !out.endsWith('\n')) out += '\n';
    });
    return out;
  };
  return walk(root).replace(/\u200b/g, '');
}

/** 按空行切段，代码围栏里的空行不切；列表项之间的空行也不切（免得父子层级被拆散） */
const LIST_LINE_RE = /^\s*([-*+]|\d+[.)])\s+/;
/** 列表行的符号类型：有序 ol / 无序 ul，不是列表行返回空 */
const listKindOf = (line) =>
  /^\s*\d+[.)]\s+/.test(line) ? 'ol' : /^\s*[-*+]\s+/.test(line) ? 'ul' : '';
function splitBlocks(src) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let cur = [];
  let fence = false;
  for (let k = 0; k < lines.length; k++) {
    const line = lines[k];
    if (/^```/.test(line.trim())) fence = !fence;
    if (!fence && /^\s*$/.test(line)) {
      // 到底连了几个空行：1 个是段与段的正常分隔，多出来的每个 = 用户自己留的空段
      let run = 1;
      while (k + run < lines.length && /^\s*$/.test(lines[k + run])) run++;
      let next = null;
      for (let j = k + run; j < lines.length; j++) {
        if (!/^\s*$/.test(lines[j])) {
          next = lines[j];
          break;
        }
      }
      const prevLine = cur.length ? cur[cur.length - 1] : null;
      const prevKind = prevLine ? listKindOf(prevLine) : '';
      const nextKind = next ? listKindOf(next) : '';
      // 只有一个空行、且两侧是同一类列表：留着它当同一块，层级才不会断
      if (run === 1 && prevKind && nextKind && prevKind === nextKind) {
        if (cur.length > 1) cur.push('');
        continue;
      }
      if (cur.length) {
        out.push(cur.join('\n'));
        cur = [];
      }
      // 空白段：有前文、后面还有内容时，每多一个空行就补一个空块
      if (out.length && next !== null) {
        for (let i = 1; i < run; i++) out.push('');
      }
      k += run - 1;
      continue;
    }
    cur.push(line);
  }
  if (cur.length) out.push(cur.join('\n'));
  while (out.length && !String(out[out.length - 1]).trim()) out.pop();
  return out;
}

function paintBlock(blk) {
  blk.classList.remove('is-editing');
  blk.removeAttribute('contenteditable');
  const src = blk.dataset.src || '';
  blk.innerHTML = src.trim() ? MD.render(src) : '<br>';
}

function blockNode(src) {
  const blk = document.createElement('div');
  blk.className = 'blk';
  blk.dataset.src = src || '';
  paintBlock(blk);
  return blk;
}

/** 源码 → 编辑用节点（图片就显示成图） */
function sourceNodes(src) {
  const frag = document.createDocumentFragment();
  let last = 0;
  let m;
  IMG_MD_RE.lastIndex = 0;
  while ((m = IMG_MD_RE.exec(src))) {
    if (m.index > last) frag.appendChild(document.createTextNode(src.slice(last, m.index)));
    frag.appendChild(makeImgNode(m[1], m[2], Number(m[3]) || 0));
    last = m.index + m[0].length;
  }
  if (last < src.length) frag.appendChild(document.createTextNode(src.slice(last)));
  return frag;
}

/** 渲染态里点在第几个字（用于进入编辑时把光标放对地方） */
function visibleIndexAtPoint(blk, x, y) {
  let range = null;
  if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(x, y);
  else if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (p) {
      range = document.createRange();
      range.setStart(p.offsetNode, p.offset);
    }
  }
  if (!range || !blk.contains(range.startContainer)) return null;
  const pre = document.createRange();
  pre.selectNodeContents(blk);
  try {
    pre.setEnd(range.startContainer, range.startOffset);
  } catch {
    return null;
  }
  let n = 0;
  pre.cloneContents().childNodes.forEach((c) => {
    if (c.nodeType === 3) n += c.nodeValue.length;
    else if (c.nodeName !== 'IMG' && !(c.classList && c.classList.contains('md-img'))) n += c.textContent.length;
  });
  return n;
}

/** 可见字符序号 → 源码下标（跳过 ** ` [] (url) # 之类看不见的标记） */
function visibleIndexToSource(src, vis) {
  let vi = 0;
  let si = 0;
  const n = src.length;
  while (si < n && vi < vis) {
    const ch = src[si];
    if (ch === '!' && src[si + 1] === '[') {
      const m = /^!\[[^\]]*\]\([^)\s]+\)(?:\{width=\d+\})?/.exec(src.slice(si));
      if (m) {
        si += m[0].length;
        continue;
      }
    }
    if (src.startsWith('**', si)) {
      si += 2;
      continue;
    }
    if (ch === '*' || ch === '`') {
      si += 1;
      continue;
    }
    if (ch === '[') {
      const m = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(src.slice(si));
      if (m) {
        const label = m[1];
        if (vi + label.length <= vis) {
          vi += label.length;
          si += m[0].length;
          continue;
        }
        si += 1 + (vis - vi);
        vi = vis;
        break;
      }
    }
    if (si === 0 || src[si - 1] === '\n') {
      const m = /^(#{1,3}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/.exec(src.slice(si));
      if (m) {
        si += m[0].length;
        continue;
      }
    }
    if (ch === '\n') {
      si += 1;
      continue;
    }
    vi += 1;
    si += 1;
  }
  return si;
}

function placeCaret(root, offset) {
  let acc = 0;
  let done = false;
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (done) return;
      if (c.nodeType === 3) {
        const len = c.nodeValue.length;
        if (acc + len >= offset) {
          const r = document.createRange();
          r.setStart(c, Math.max(0, offset - acc));
          r.collapse(true);
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
          done = true;
          return;
        }
        acc += len;
      } else if (c.nodeType === 1 && !(c.classList && c.classList.contains('ed-img'))) {
        walk(c);
      }
    }
  };
  walk(root);
  if (!done) {
    const r = document.createRange();
    r.selectNodeContents(root);
    r.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }
}

/** 块内可见文本的长度（跳过图片节点，和 placeCaret 的偏移口径一致） */
function visibleTextLen(root) {
  let n = 0;
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) n += c.nodeValue.length;
      else if (c.nodeType === 1 && !(c.classList && c.classList.contains('ed-img'))) walk(c);
    }
  };
  walk(root);
  return n;
}

/** 光标是否停在块的最前面（前面既没有字也没有图） */
function caretAtBlockStart(blk) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return false;
  const r = sel.getRangeAt(0);
  if (!r.collapsed || !blk.contains(r.startContainer)) return false;
  try {
    const head = document.createRange();
    head.setStart(blk, 0);
    head.setEnd(r.startContainer, r.startOffset);
    const frag = head.cloneContents();
    if (frag.textContent.replace(/\u200b/g, '').length) return false;
    if (frag.querySelector && frag.querySelector('img')) return false;
    return true;
  } catch {
    return false;
  }
}

/** 识别一行的列表标记：返回 {indent, mark, raw} 或 null
 *  支持：-  *  +  ｜  1.  2)  ｜  a.  A) 等 */
function lineMarker(line) {
  const m = /^(\s*)([-*+]|\d+[.)]|[a-zA-Z][.)])\s+/.exec(line || '');
  if (!m) return null;
  return { indent: m[1], mark: m[2], raw: m[0] };
}

/** 生成下一个标记串：保留原缩进，序号 +1（数字/字母都递增） */
function nextMarker(line) {
  const lm = lineMarker(line);
  if (!lm) return '';
  const { indent, mark } = lm;
  if (/^[-*+]$/.test(mark)) return indent + mark + ' ';
  const sep = mark.slice(-1);
  if (/^\d/.test(mark)) {
    return indent + (parseInt(mark, 10) + 1) + sep + ' ';
  }
  const ch = mark[0];
  const code = ch.toUpperCase().charCodeAt(0);
  if (code >= 90) return indent + mark + ' '; // 到 z/Z 不再递增
  const next = ch === ch.toLowerCase()
    ? String.fromCharCode(code + 1).toLowerCase()
    : String.fromCharCode(code + 1);
  return indent + next + sep + ' ';
}

/** 光标在当前编辑块内的可见文本偏移（用于缩进后保持光标位置） */
function caretOffsetIn(blk) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return 0;
  const r = sel.getRangeAt(0);
  try {
    const h = document.createRange();
    h.setStart(blk, 0);
    h.setEnd(r.startContainer, r.startOffset);
    return h.toString().replace(/\u200b/g, '').length;
  } catch {
    return 0;
  }
}

/** 选中整个编辑区（跨块）。块是各自的编辑宿主，浏览器默认只选得到一块，
 *  这里手动建一个覆盖全部内容的 Range，复制时再换回 Markdown 源码。 */
function selectAllEditor() {
  commitEditing();
  const range = document.createRange();
  range.selectNodeContents(els.editor);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  edState.selectAll = true;
}

/** 光标前有多少个「看得见的字」（图片、零宽字符不算），和 visibleIndexAtPoint 同一套算法 */
function visibleTextBefore(blk, node, offset) {
  if (!node || !blk.contains(node)) return null;
  const pre = document.createRange();
  try {
    pre.setStart(blk, 0);
    pre.setEnd(node, offset);
  } catch {
    return null;
  }
  let n = 0;
  pre.cloneContents().childNodes.forEach((c) => {
    if (c.nodeType === 3) n += c.nodeValue.replace(/\u200b/g, '').length;
    else if (c.nodeName !== 'IMG' && !(c.classList && c.classList.contains('md-img'))) {
      n += c.textContent.replace(/\u200b/g, '').length;
    }
  });
  return n;
}

/** 块数组 → Markdown：正常块之间空一行，空块只补一个换行（等于用户自己留的空段） */
function joinBlockSources(parts) {
  let text = '';
  parts.forEach((s, i) => {
    if (i > 0) text += s ? '\n\n' : '\n';
    text += s;
  });
  return text.trim();
}

/** 把当前选区换成 Markdown 源码：管它选的是句子还是半段，符号不丢 */
function markdownOfSelection() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return '';
  const range = sel.getRangeAt(0);
  if (range.collapsed) return '';
  const parts = [];
  for (const b of els.editor.querySelectorAll('.blk')) {
    let hit = false;
    try {
      hit = range.intersectsNode(b);
    } catch {
      hit = false;
    }
    if (!hit) continue;
    const src = (b === edState.editing ? nodeToMarkdown(b) : b.dataset.src || '').replace(/\n+$/, '');
    if (!src) continue;
    const inner = document.createRange();
    inner.selectNodeContents(b);
    const startsBefore = range.compareBoundaryPoints(Range.START_TO_START, inner) <= 0;
    const endsAfter = range.compareBoundaryPoints(Range.END_TO_END, inner) >= 0;
    if (startsBefore && endsAfter) {
      parts.push(src);
      continue;
    }
    let si = 0;
    if (!startsBefore) {
      const v = visibleTextBefore(b, range.startContainer, range.startOffset);
      si = v == null ? 0 : visibleIndexToSource(src, v);
    }
    let ei = src.length;
    if (!endsAfter) {
      const v = visibleTextBefore(b, range.endContainer, range.endOffset);
      ei = v == null ? src.length : visibleIndexToSource(src, v);
    }
    if (ei > si) parts.push(src.slice(si, ei));
  }
  return joinBlockSources(parts);
}

function enterEdit(blk, ev, caretAtEnd) {
  if (!blk || edState.editing === blk) return;
  edState.selectAll = false;
  commitEditing();
  const src = blk.dataset.src || '';
  let vis = null;
  if (ev) vis = visibleIndexAtPoint(blk, ev.clientX, ev.clientY);
  blk.innerHTML = '';
  blk.appendChild(sourceNodes(src));
  blk.setAttribute('contenteditable', 'true');
  blk.classList.add('is-editing');
  edState.editing = blk;
  els.editor.classList.remove('is-empty');
  blk.focus();
  if (vis == null) placeCaret(blk, caretAtEnd ? src.length : 0);
  else placeCaret(blk, visibleIndexToSource(src, vis));
}

/** 收尾：把编辑中的块存回源码并重新排版 */
function commitEditing() {
  const blk = edState.editing;
  if (!blk) return;
  edState.editing = null;
  const src = nodeToMarkdown(blk).replace(/\n+$/, '');
  blk.dataset.src = src;
  paintBlock(blk);
}

function getEditorMarkdown() {
  const blocks = Array.from(els.editor.querySelectorAll('.blk'));
  const parts = blocks.map((b) => (b === edState.editing ? nodeToMarkdown(b) : b.dataset.src || ''));
  const text = joinBlockSources(parts);
  return text ? text + '\n' : '';
}

function setEditorMarkdown(body) {
  edState.editing = null;
  const ed = els.editor;
  ed.innerHTML = '';
  const parts = splitBlocks(body);
  if (!parts.length) parts.push('');
  parts.forEach((p) => ed.appendChild(blockNode(p)));
  const blank = !String(body || '').trim();
  ed.classList.toggle('is-empty', blank);
  const only = ed.querySelector('.blk');
  if (only) {
    only.classList.toggle('is-placeholder', blank);
    if (blank) only.dataset.placeholder = PLACEHOLDER;
  }
}

/** 光标处回车：把后半截切出去，另起一段 */
function splitAtCaret() {
  const blk = edState.editing;
  if (!blk) return;
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const tailRange = document.createRange();
  tailRange.setStart(range.endContainer, range.endOffset);
  tailRange.setEndAfter(blk.lastChild || blk);
  const frag = tailRange.extractContents();
  const tailBox = document.createElement('div');
  tailBox.appendChild(frag);
  const tail = nodeToMarkdown(tailBox).replace(/^\n+/, '');
  const head = nodeToMarkdown(blk).replace(/\n+$/, '');

  const headSrc = head;
  blk.dataset.src = headSrc;
  blk.textContent = '';
  blk.appendChild(sourceNodes(headSrc));
  blk.setAttribute('contenteditable', 'true');
  blk.classList.add('is-editing');

  // 续号要看光标所在的那一行（块内最后一行），不是整块的第一行——
  // 这样嵌套的 "a. "、"  2. " 也能正确续出 "b. "、"  3. "，缩进层级保持不变
  const curLine = head.split('\n').pop() || '';
  const tailFirstLine = tail.split('\n')[0] || '';
  const lm = lineMarker(curLine);
  // 去掉标记后当前行没内容 = 空列表项：回车退出列表，不续号（飞书/Typora 行为）
  const curContent = lm ? curLine.slice(lm.raw.length).trim() : curLine.trim();
  const tailHasMark = /^\s*([-*+]|\d+[.)]|[a-zA-Z][.)])\s+/.test(tailFirstLine);
  const newPrefix = (!curContent || tailHasMark) ? '' : nextMarker(curLine);

  const content = tailHasMark
    ? tail.replace(/^\s+/, '')
    : newPrefix + tail;
  const nb = blockNode(content);
  blk.parentNode.insertBefore(nb, blk.nextSibling);
  edState.editing = null;
  paintBlock(blk);
  enterEdit(nb, null, false);
  // 续出来的标记不该挡着输入：光标落在标记后面
  if (newPrefix) placeCaret(nb, newPrefix.length);
  els.editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function listPrefix(src) {
  const t = String(src || '').trim();
  // 行里只有标记本身（"2."、"2. "、"2. ")也算列表，别把续号弄丢
  const m = /^([-*+]|\d+[.)])(?:\s+|$)/.exec(t);
  if (!m) return '';
  if (/^\d/.test(m[1])) {
    const n = parseInt(m[1], 10) + 1;
    return m[1].replace(/^\d+/, String(n)) + ' ';
  }
  return m[1] + ' ';
}

function ensureBlock() {
  let blk = els.editor.querySelector('.blk');
  if (!blk) {
    blk = blockNode('');
    els.editor.appendChild(blk);
  }
  return blk;
}

function insertNodeAtCaret(node) {
  let blk = edState.editing;
  if (!blk) blk = ensureBlock();
  const sel = window.getSelection();
  const inside = edState.editing && sel.rangeCount && blk.contains(sel.anchorNode);
  if (!inside) {
    if (blk.textContent || blk.querySelector('.ed-img')) blk.appendChild(document.createTextNode('\n'));
    blk.appendChild(node);
    blk.appendChild(document.createTextNode('\n'));
  } else {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(node);
    const after = document.createTextNode('\n');
    node.parentNode.insertBefore(after, node.nextSibling);
    const nr = document.createRange();
    nr.setStartAfter(after);
    nr.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nr);
  }
  els.editor.dispatchEvent(new Event('input', { bubbles: true }));
}

async function uploadImages(files) {
  const list = Array.from(files).filter((f) => f && f.type && f.type.startsWith('image/'));
  if (!list.length) return;
  for (const file of list) {
    try {
      setSaveState('saving');
      const dataUrl = await shrinkImage(file);
      const res = await api('/api/asset', { method: 'POST', body: JSON.stringify({ data: dataUrl }) });
      insertNodeAtCaret(makeImgNode('图片', res.url, 0));
      setSaveState('idle');
    } catch (err) {
      setSaveState('error');
      showBanner('图片没存进去：' + err.message);
      return;
    }
  }
}

/** 拖图柄松手：改这一块源码里第 idx 张图的宽度 */
function setImageWidth(blk, idx, width) {
  if (!blk) return;
  if (blk === edState.editing) {
    const nodes = blk.querySelectorAll('.ed-img');
    const node = nodes[idx];
    if (!node) return;
    node.dataset.w = String(width);
    const img = node.querySelector('img');
    if (img) img.style.width = width + 'px';
    els.editor.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  let i = 0;
  blk.dataset.src = String(blk.dataset.src || '').replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)(?:\{width=\d+\})?/g,
    (m) => {
      const hit = i++ === idx;
      if (!hit) return m;
      return m.replace(/\{width=\d+\}$/, '') + `{width=${width}}`;
    }
  );
  paintBlock(blk);
  els.editor.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ------------------------------ 纸色 ------------------------------ */

const PAPERS = [
  { id: 'xuan', name: '宣纸', bg: '#f7f4ee', panel: '#efeae1', panel2: '#e8e2d7', ink: '#2a2622', soft: '#6d665d', faint: '#9a9288', line: '#ded7cb', accent: '#a65a43', accentSoft: '#f0e2db' },
  { id: 'wuai', name: '雾霭', bg: '#e8ecf1', panel: '#dfe4ea', panel2: '#d6dce4', ink: '#232a33', soft: '#5d6875', faint: '#8b95a1', line: '#ccd4de', accent: '#5b6b82', accentSoft: '#e0e7ef' },
  { id: 'qingci', name: '青瓷', bg: '#e6ece7', panel: '#dce4dd', panel2: '#d3ddd5', ink: '#22302a', soft: '#576a60', faint: '#87968c', line: '#cbd8ce', accent: '#5f7b6a', accentSoft: '#dee8e1' },
  { id: 'nuansha', name: '暖砂', bg: '#f4e9da', panel: '#ebdfcd', panel2: '#e3d6c2', ink: '#3a2c22', soft: '#6f5c4b', faint: '#a08b75', line: '#dbcbb4', accent: '#a8714b', accentSoft: '#f1e1cf' },
  { id: 'ouhe', name: '藕荷', bg: '#ece6ef', panel: '#e2dae7', panel2: '#d9d0df', ink: '#2d2634', soft: '#635870', faint: '#95889f', line: '#d6cbdc', accent: '#86628f', accentSoft: '#e8dfec' },
  { id: 'haiyan', name: '海盐', bg: '#e3eae9', panel: '#d8e2e1', panel2: '#cddad8', ink: '#1f2b2a', soft: '#4f6462', faint: '#839794', line: '#c6d5d3', accent: '#55807a', accentSoft: '#dbe8e6' },
  { id: 'moye', name: '墨夜', bg: '#1b1e22', panel: '#21252a', panel2: '#282d33', ink: '#e8e6e1', soft: '#a7a49d', faint: '#79766f', line: '#2e3338', accent: '#c98a6a', accentSoft: '#33251f' },
  { id: 'yehang', name: '夜航', bg: '#161c25', panel: '#1d2531', panel2: '#242d3a', ink: '#dfe5ec', soft: '#9aa7b6', faint: '#6e7a89', line: '#2a3342', accent: '#7f9ec4', accentSoft: '#1f2a38' },
];

const PAPER_VARS = [
  ['--bg', 'bg'],
  ['--panel', 'panel'],
  ['--panel-2', 'panel2'],
  ['--ink', 'ink'],
  ['--ink-soft', 'soft'],
  ['--ink-faint', 'faint'],
  ['--line', 'line'],
  ['--accent', 'accent'],
  ['--accent-soft', 'accentSoft'],
];

function applyPaper(id) {
  const paper = PAPERS.find((p) => p.id === id);
  const root = document.documentElement;
  if (!paper) {
    PAPER_VARS.forEach(([v]) => root.style.removeProperty(v));
    delete root.dataset.paper;
    localStorage.removeItem('daybook.paper');
    return;
  }
  PAPER_VARS.forEach(([v, key]) => root.style.setProperty(v, paper[key]));
  root.dataset.paper = paper.id;
  localStorage.setItem('daybook.paper', paper.id);
}

function renderSwatches() {
  const cur = localStorage.getItem('daybook.paper') || 'xuan';
  const swatch = (p) =>
    `<button class="swatch ${p.id === cur ? 'is-on' : ''}" data-paper="${p.id}" title="${p.name}">
      <span class="swatch-chip" style="background:${p.bg};border-color:${p.line}">
        <span class="swatch-ink" style="background:${p.ink}"></span>
      </span>
      <span class="swatch-name">${p.name}</span>
    </button>`;
  els.paperSwatches.innerHTML = PAPERS.map(swatch).join('');
}

/* ------------------------------ 排版助手 ------------------------------ */

function currentTypesetOptions() {
  return {
    cjkSpace: els.tsCjkSpace.checked,
    punct: els.tsPunct.checked,
    spaces: els.tsSpaces.checked,
    halfwidth: els.tsHalf.checked,
    blankLines: els.tsBlank.checked,
  };
}

function updateTypesetHint() {
  const ed = els.editor;
  const sel = window.getSelection();
  const hasSel = sel.rangeCount > 0 && !sel.isCollapsed && ed.contains(sel.anchorNode);
  const n = hasSel ? String(sel).length : 0;
  els.tsHint.textContent = hasSel ? `作用范围：选中的 ${n} 个字` : '作用范围：全文';
}

function runTypeset() {
  const ed = els.editor;
  const sel = window.getSelection();
  const hasSel = sel.rangeCount > 0 && !sel.isCollapsed && ed.contains(sel.anchorNode);
  const opts = currentTypesetOptions();

  // 选中一段就只改那段；选中里带着图片则退回全文，免得图片被文本替换掉
  if (hasSel) {
    const range = sel.getRangeAt(0);
    if (!range.cloneContents().querySelector('.ed-img')) {
      const raw = range.toString();
      const out = window.Tidy.tidyText(raw, opts).replace(/\n$/, '');
      if (out === raw) {
        showBanner('选中的这段已经很整齐了。');
        return;
      }
      range.deleteContents();
      const node = document.createTextNode(out);
      range.insertNode(node);
      const nr = document.createRange();
      nr.setStartAfter(node);
      nr.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nr);
      ed.dispatchEvent(new Event('input'));
      els.typesetPop.hidden = true;
      showBanner('选中的文字已整理。');
      return;
    }
  }

  const src = getEditorMarkdown();
  const out = window.Tidy.tidyText(src, opts);
  if (out === src) {
    showBanner('已经很整齐了，这一版没有需要动的地方。');
    return;
  }
  setEditorMarkdown(out.replace(/\n$/, ''));
  els.editor.dispatchEvent(new Event('input'));
  els.typesetPop.hidden = true;
  showBanner('全文已整理：空格、标点、空行都顺过了。');
  ed.focus();
}

function applyEntry(entry) {
  els.mood.value = entry.mood || '';
  els.weather.value = entry.weather || '';
  els.time.value = entry.time || '';
  els.tags.value = (entry.tags || []).join(', ');
  setEditorMarkdown(entry.body || '');
  state.fileMtime = entry.mtime;
  state.dirty = false;
  updateWordCount();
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

async function openEntry(id, { force = false } = {}) {
  if (state.dirty && !force) await saveNow();
  const entry = await api(`/api/entry?date=${encodeURIComponent(id)}`);
  const key = entry.id || id;
  const date = entry.date || key.slice(0, 10);
  state.current = key;
  revealDate(date);
  hideBanner();
  els.title.innerHTML = MD.esc(fmtTitle(date)) + (entry.seq > 1 ? ` <span class="seq-badge">第${entry.seq}篇</span>` : '');
  const rel = relLabel(date);
  els.sub.textContent = `${WEEK[asDate(date).getDay()]}${rel ? ' · ' + rel : ''} · ${key}.md.enc`;
  applyEntry(entry);
  renderList();
  if (!entry.exists) els.editor.focus();
}

/** 「今天」「新一篇」：时间还空着就按此刻补上。
 *  已经有时间的不动——那一篇写的时候就是那个点，改成现在等于篡改记录。 */
function stampNowTime() {
  if (String(els.time.value || '').trim()) return;
  const d = new Date();
  els.time.value = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  state.dirty = true;
  setSaveState('dirty');
  scheduleSave();
}

/** 某一天最后写的那一篇（列表里同一天按序号升序） */
function latestIdForDate(date) {
  const items = state.entries.filter((e) => e.date === date);
  return items.length ? items[items.length - 1].id : date;
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveNow(), 700);
}

async function saveNow() {
  clearTimeout(state.saveTimer);
  if (!state.current || !state.dirty || state.saving) return;

  const timeVal = normalizeTime(els.time.value);
  if (timeVal === null) {
    setSaveState('error');
    showBanner('时间写不成 24 小时制，按 16:47 这样填（只写到分钟）。');
    return;
  }
  if (els.time.value !== timeVal) els.time.value = timeVal;

  const payload = {
    date: state.current,
    mood: els.mood.value,
    weather: els.weather.value,
    time: timeVal,
    tags: parseTags(els.tags.value),
    body: getEditorMarkdown(),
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
        const item = data.items.find((i) => i.id === state.current);
        const remoteMtime = item ? item.mtime : 0;
        if (remoteMtime !== state.fileMtime) {
          if (state.dirty) {
            showBanner('这一篇的内容在别处被改过了，但你正在写。', '载入最新版本', async () => {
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
  await loadList({ silent: true });
  const startAt = state.entries.find((e) => e.date === todayStr()) || state.entries[0];
  await openEntry(startAt ? startAt.id : todayStr());
  startPolling();

  if (extra && extra.imported) {
    showBanner(`已把 ${extra.imported} 篇原有明文日记加密，原件归档在 .daybook/plaintext-archive 里。`);
  }
}

async function boot() {
  const paper = localStorage.getItem('daybook.paper');
  applyPaper(paper && paper !== 'none' ? paper : 'xuan');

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
    scheduleSave();
  };

  els.editor.addEventListener('input', onEdit);
  // 空文档时显示占位提示；一旦有字或图就收起来
  els.editor.addEventListener('input', () => {
    const blank = !getEditorMarkdown().trim();
    els.editor.classList.toggle('is-empty', blank);
    if (!blank) {
      els.editor.querySelectorAll('.blk.is-placeholder').forEach((b) => b.classList.remove('is-placeholder'));
    }
  });
  [els.mood, els.weather, els.time].forEach((el) => el.addEventListener('change', onEdit));
  els.time.addEventListener('blur', () => {
    const v = normalizeTime(els.time.value);
    if (v !== null) els.time.value = v;
  });
  els.tags.addEventListener('change', onEdit);

  // 粘贴：图片存进加密附件并就地显示；纯文本只留文字，别把网页样式带进来
  els.editor.addEventListener('paste', (e) => {
    const cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    const items = Array.from(cd.items || []);
    const files = items
      .filter((it) => it.kind === 'file' && it.type && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (files.length) {
      e.preventDefault();
      uploadImages(files);
      return;
    }
    const text = cd.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    if (edState.editing) {
      document.execCommand('insertText', false, text);
    } else {
      const blk = ensureBlock();
      blk.classList.add('is-editing');
      blk.setAttribute('contenteditable', 'true');
      edState.editing = blk;
      blk.textContent = (blk.textContent || '') + text;
      blk.focus();
      els.editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  els.editor.addEventListener('keydown', (e) => {
    const blk = edState.editing;
    if (!blk) return;
    if (e.isComposing) return;

    // 回车 = 断成下一段；列表里回车自动续上标记
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      splitAtCaret();
      return;
    }

    // Tab：整块加两级缩进；Shift+Tab：反缩进（飞书文档里列表项的 Tab 行为）
    if (e.key === 'Tab') {
      e.preventDefault();
      const src = nodeToMarkdown(blk);
      const pos = caretOffsetIn(blk);
      const lines = src.split('\n');
      const nextLines = e.shiftKey
        ? lines.map((l) => l.replace(/^ {1,2}/, ''))
        : lines.map((l) => (l ? '  ' + l : l));
      const nextSrc = nextLines.join('\n');
      blk.textContent = '';
      blk.appendChild(sourceNodes(nextSrc));
      placeCaret(blk, e.shiftKey ? Math.max(0, pos - 2) : pos + 2);
      els.editor.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    // 段首退格：空段落就删掉，回到上一段末尾
    if (e.key === 'Backspace' && !nodeToMarkdown(blk).replace(/\n/g, '').trim()) {
      const prev = blk.previousElementSibling;
      if (!prev) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      edState.editing = null;
      blk.remove();
      if (!els.editor.querySelector('.blk')) setEditorMarkdown('');
      paintBlock(prev);
      enterEdit(prev, null, true);
      els.editor.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    // 缩进子项（前面有空格）在块首按退格：先减一级缩进，别直接合并
    if (e.key === 'Backspace' && !e.altKey && !e.metaKey && !e.ctrlKey && caretAtBlockStart(blk)) {
      const src = nodeToMarkdown(blk);
      if (/^ {2,}/.test(src)) {
        const stripped = src.replace(/^ {1,2}/, '');
        blk.textContent = '';
        blk.appendChild(sourceNodes(stripped));
        placeCaret(blk, 0);
        e.preventDefault();
        els.editor.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
    }

    // 段首退格（这一段有内容）：并到上一段的末尾，光标停在拼接处
    if (e.key === 'Backspace' && !e.altKey && !e.metaKey && !e.ctrlKey && caretAtBlockStart(blk)) {
      const prev = blk.previousElementSibling;
      e.preventDefault();
      if (!prev) return;
      const prevSrc = prev.dataset.src || '';
      // 上一段是代码块时别乱并，免得把围栏拼坏
      if (/^```/.test(prevSrc.trim())) return;
      let curSrc = nodeToMarkdown(blk).replace(/\n+$/, '');
      // 自己是列表项：并进上一项时把自己行首的符号去掉
      curSrc = curSrc.replace(/^\s*([-*+]|\d+[.)])\s+/, '');
      if (!curSrc.trim()) return;
      edState.editing = null;
      blk.remove();
      enterEdit(prev, null, false);
      const at = visibleTextLen(prev);
      prev.appendChild(sourceNodes(curSrc));
      placeCaret(prev, at);
      els.editor.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
  });

  // 点段落：进入编辑（露出这一段的源码）；拖图片右下角：就地改宽度
  els.editor.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.ed-img-grip, .md-img-grip');
    if (grip) {
      const wrap = grip.closest('.ed-img, .md-img');
      const img = wrap && wrap.querySelector('img');
      if (!img) return;
      e.preventDefault();
      const blk = wrap.closest('.blk');
      const idx = Array.from(blk.querySelectorAll('.ed-img, .md-img')).indexOf(wrap);
      const startX = e.clientX;
      const startW = img.getBoundingClientRect().width;
      let width = Math.round(startW);
      const min = wrap.classList.contains('ed-img') ? 60 : 80;
      const move = (ev) => {
        width = Math.max(min, Math.min(1600, Math.round(startW + ev.clientX - startX)));
        img.style.width = width + 'px';
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        setImageWidth(blk, idx, width);
      };
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {
        /* 忽略 */
      }
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
      return;
    }

    const blk = e.target.closest('.blk');
    if (!blk || blk === edState.editing) return;
    edState.selectAll = false;
    // 关键：这里不能 preventDefault，也不能马上重排节点，否则浏览器根本起不了拖动选区。
    // 先记一笔，松手时再看：没拖出选区 = 想编辑，拖出了 = 想选字。
    pendingEdit = { blk, x: e.clientX, y: e.clientY };
  });

  // 松手：选区是空的才进编辑；只要拖出了字来，就老老实实留着选区，不抢
  const finishPointer = (e) => {
    const pend = pendingEdit;
    pendingEdit = null;
    if (!pend) return;
    const sel = window.getSelection();
    const hasSel = sel && sel.rangeCount > 0 && !sel.isCollapsed;
    if (hasSel) return;
    if (edState.editing === pend.blk) return;
    enterEdit(pend.blk, e, false);
  };
  els.editor.addEventListener('pointerup', finishPointer);
  document.addEventListener('pointerup', (e) => {
    if (pendingEdit && !els.editor.contains(e.target)) pendingEdit = null;
  });
  document.addEventListener('pointercancel', () => {
    pendingEdit = null;
  });

  // ⌘A / Ctrl+A：整篇全选（块是各自的编辑宿主，浏览器默认只选得中当前一块）
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    if (e.key.toLowerCase() !== 'a' || e.altKey) return;
    const sel0 = window.getSelection();
    const selInEditor = !!(sel0 && sel0.anchorNode && els.editor.contains(sel0.anchorNode));
    const insideEditor =
      els.editor.contains(document.activeElement) || edState.editing || edState.selectAll || selInEditor;
    if (!insideEditor) return;
    // 光标在别的输入框（心情、天气、标签、搜索）时就别抢
    const el = document.activeElement;
    if (el && el !== document.body && !els.editor.contains(el) && !edState.selectAll) return;
    e.preventDefault();
    selectAllEditor();
  });

  // 整篇选中后按 ⌘C / Ctrl+C：直接把 Markdown 源码送进剪贴板
  // （浏览器默认的复制只会给排过版的纯文本，Markdown 符号全丢）
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    if (e.key.toLowerCase() !== 'c' || !edState.selectAll) return;
    const text = getEditorMarkdown();
    if (!text) return;
    e.preventDefault();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
  });

  // 复制：整个编辑区 → 全文 Markdown；选中一段 → 只把那一段换成 Markdown
  // （浏览器默认的复制只会给排过版的纯文本，**加粗**、- 列表这些符号全丢）
  els.editor.addEventListener('copy', (e) => {
    const text = edState.selectAll ? getEditorMarkdown() : markdownOfSelection();
    if (!text) return;
    e.preventDefault();
    if (e.clipboardData) {
      e.clipboardData.setData('text/plain', text);
      e.clipboardData.setData('text/markdown', text);
    }
  });

  // 点到编辑器外面就把这一段收尾排版
  // 注意：判断“点在哪”必须看事件路径，不能用 contains(e.target)。
  // 进入编辑会把被点中的那个节点换掉，此时 e.target 已脱离文档树，
  // contains 会误判成“点在编辑区外”，刚进的编辑态会被立刻收掉。
  document.addEventListener('pointerdown', (e) => {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const inside = path.length
      ? path.includes(els.editor)
      : els.editor.contains(e.target);
    if (!inside) {
      edState.selectAll = false;
      commitEditing();
    }
  });

  els.editor.addEventListener('dragover', (e) => {
    const items = Array.from((e.dataTransfer && e.dataTransfer.items) || []);
    if (items.some((it) => it.type && it.type.startsWith('image/'))) e.preventDefault();
  });
  els.editor.addEventListener('drop', (e) => {
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    e.preventDefault();
    uploadImages(files);
  });

  els.list.addEventListener('click', (e) => {
    const head = e.target.closest('.group-head');
    if (head) {
      toggleFold(head.dataset.foldKind, head.dataset.foldId);
      return;
    }
    const row = e.target.closest('.entry');
    if (row) openEntry(row.dataset.id);
  });

  els.btnToday.addEventListener('click', async () => {
    await openEntry(latestIdForDate(todayStr()));
    stampNowTime();
    if (!state.entries.some((e) => e.date === todayStr())) {
      // 今天还是空的：提醒怎么再起一篇
      showBanner('今天还没写。写满一篇后想接着写，点右边「新一篇」。', null, null);
    }
  });

  // 同一天再起一篇：今天已经有几篇，就接着编号
  els.btnNew.addEventListener('click', async () => {
    if (state.dirty) await saveNow();
    try {
      const { id } = await api(`/api/nextid?date=${encodeURIComponent(todayStr())}`);
      await openEntry(id);
      stampNowTime();
    } catch (err) {
      showBanner('新建失败：' + err.message);
    }
  });

  els.btnExpandAll.addEventListener('click', () => expandAll(!allExpanded()));

  // 纸色
  renderSwatches();
  els.btnPaper.addEventListener('click', (e) => {
    e.stopPropagation();
    els.paperPop.hidden = !els.paperPop.hidden;
    els.typesetPop.hidden = true;
    renderSwatches();
  });
  els.paperSwatches.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-paper]');
    if (!btn) return;
    applyPaper(btn.dataset.paper);
    renderSwatches();
  });

  // 排版助手
  els.btnTypeset.addEventListener('click', (e) => {
    e.stopPropagation();
    els.typesetPop.hidden = !els.typesetPop.hidden;
    els.paperPop.hidden = true;
    updateTypesetHint();
  });
  els.tsRun.addEventListener('click', runTypeset);
  document.addEventListener('selectionchange', () => {
    if (!els.typesetPop.hidden) updateTypesetHint();
  });
  document.addEventListener('click', (e) => {
    if (
      !e.target.closest('.popover') &&
      !e.target.closest('#btnPaper') &&
      !e.target.closest('#btnTypeset')
    ) {
      els.paperPop.hidden = true;
      els.typesetPop.hidden = true;
    }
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
      const img = res.assets ? `、${res.assets} 张图片` : '';
      showBanner(`已导出 ${res.count} 篇明文 Markdown${img} 到 ${res.dir}`, null, null);
    } catch (err) {
      showBanner('导出失败：' + err.message);
    }
  });

  els.btnDelete.addEventListener('click', async () => {
    if (!state.current) return;
    const label = fmtTitle(state.current.slice(0, 10)) + (/^.+-\d+$/.test(state.current) ? ` 第${state.current.split('-').pop()}篇` : '');
    if (!window.confirm(`把这一篇移到废纸篓？\n${label}`)) return;
    try {
      await api(`/api/entry?date=${encodeURIComponent(state.current)}`, { method: 'DELETE' });
      state.current = null;
      state.dirty = false;
      const data = await loadList();
      const next = data.items[0];
      await openEntry(next ? next.id : todayStr());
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
      els.btnNew.click();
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

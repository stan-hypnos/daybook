'use strict';
/* 从 Obsidian 那种「按月分节、按日分小标题」的流水账 Markdown 里抽出按天的日记。
 *
 * 支持的写法：
 *   ## 2025 年 12 月        ← 年月分组（可省略年份，靠前后文推断）
 *   ## 1 月                 ← 只有月
 *   ### 12 月 31 日 周日     ← 具体一天（# 的数量随意）
 *   ## 8 月 15 日 16:47 周六 ← 有人直接把日期写成二级标题，照样认
 *
 * 同一天出现多节（例如「2 月 9 日凌晨」「2 月 9 日下午」）会合并成一篇，
 * 每节的原始小标题会作为斜体行保留在正文里，不丢信息。
 */

const MONTH_ONLY = /^(#{1,6})[ \t]*(?:(\d{4})[ \t]*年[ \t]*)?(\d{1,2})[ \t]*月[ \t]*$/;
const DAY_HEAD = /^(#{1,6})[ \t]*(?:(\d{4})[ \t]*年[ \t]*)?(\d{1,2})[ \t]*月[ \t]*(\d{1,2})[ \t]*日[ \t]*(.*)$/;

const pad = (n) => String(n).padStart(2, '0');
const WEEKDAY_ONLY = /^(?:周|星期)[一二三四五六日天]$/;
const TRAILING_WEEKDAY = /[ \t]*(?:周|星期)[一二三四五六日天]$/;

/** 「凌晨 周一」→「凌晨」；「周六」→ 空（纯星期几没有信息量） */
function cleanLabel(raw) {
  const trimmed = raw.replace(TRAILING_WEEKDAY, '').trim();
  return WEEKDAY_ONLY.test(trimmed) ? '' : trimmed;
}

function validDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * @param {string} text  文件内容
 * @param {object} opts
 * @param {number} opts.fallbackYear 没写年份、也没有前文可推断时用的年份
 * @returns {{entries: {date: string, body: string}[], issues: string[]}}
 */
function parseJournal(text, opts = {}) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const issues = [];
  let year = Number(opts.fallbackYear) || new Date().getFullYear();
  let lastMonth = 0;

  const sections = []; // {date, label, lines}
  let current = null;
  let preamble = 0;

  for (const line of lines) {
    const day = DAY_HEAD.exec(line);
    if (day) {
      const explicitYear = day[2] ? Number(day[2]) : null;
      const month = Number(day[3]);
      const dateNum = Number(day[4]);
      if (explicitYear) year = explicitYear;
      const ds = validDate(year, month, dateNum);
      if (!ds) {
        issues.push(`日期不合法，跳过：${line.trim()}`);
        current = null;
        continue;
      }
      lastMonth = month;
      current = { date: ds, label: cleanLabel((day[5] || '').trim()), lines: [] };
      sections.push(current);
      continue;
    }

    const mo = MONTH_ONLY.exec(line);
    if (mo) {
      if (mo[2]) {
        year = Number(mo[2]);
      } else if (lastMonth && Number(mo[3]) < lastMonth) {
        year += 1; // 12 月之后出现 1 月 → 跨年
      }
      lastMonth = Number(mo[3]);
      current = null; // 月份标题本身不算内容
      continue;
    }

    if (current) current.lines.push(line);
    else if (line.trim()) preamble += 1;
  }

  // 按日期合并
  const byDate = new Map();
  for (const sec of sections) {
    const body = trimBlank(sec.lines).join('\n');
    if (!byDate.has(sec.date)) byDate.set(sec.date, []);
    if (body || sec.label) byDate.get(sec.date).push({ label: sec.label, body });
  }

  const entries = [];
  for (const [date, parts] of byDate) {
    const body = parts
      .map((p) => {
        const label = p.label && !WEEKDAY_ONLY.test(p.label) ? p.label : '';
        const head = label ? `*${label}*\n\n` : '';
        return head + p.body;
      })
      .join('\n\n')
      .trim();
    entries.push({ date, body });
  }
  entries.sort((a, b) => (a.date < b.date ? -1 : 1));

  if (preamble) issues.push(`第一个日期标题之前有 ${preamble} 行内容，未导入`);
  return { entries, issues };
}

function trimBlank(arr) {
  let start = 0;
  let end = arr.length;
  while (start < end && !arr[start].trim()) start++;
  while (end > start && !arr[end - 1].trim()) end--;
  return arr.slice(start, end);
}

module.exports = { parseJournal, importFromDir };

/* ------------------------- 从目录批量导入 ------------------------- */

const MAX_FILES = 300;
const MAX_BYTES = 40 * 1024 * 1024;

/**
 * 把一个目录（通常是 Obsidian 库）里的 .md 解析成按天的日记并写进加密仓库。
 * @param {string} dir 绝对路径
 * @param {object} vault EncryptedVault 实例（必须已解锁）
 * @param {object} opts {merge: 已存在的日期是否拼接, dryRun: 只统计不落盘}
 */
function importFromDir(dir, vault, opts = {}) {
  const fs = require('fs');
  const path = require('path');

  if (!path.isAbsolute(dir)) throw new Error('请填绝对路径，例如 /Users/你/Documents/Orc');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('这个路径不存在或不是文件夹');
  if (path.resolve(dir) === path.resolve(vault.dir)) throw new Error('不能从日记本自己的目录导入');

  const files = [];
  let bytes = 0;
  (function walk(d) {
    for (const name of fs.readdirSync(d)) {
      if (name === '.obsidian' || name === 'node_modules' || name.startsWith('.')) continue;
      const full = path.join(d, name);
      const st = fs.statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (name.endsWith('.md')) {
        if (files.length >= MAX_FILES) throw new Error(`文件超过 ${MAX_FILES} 个，先缩小范围`);
        if (bytes + st.size > MAX_BYTES) throw new Error('要读的内容超过 40MB，先缩小范围');
        bytes += st.size;
        files.push(full);
      }
    }
  })(dir);

  if (!files.length) throw new Error('这个文件夹里没找到 .md 文件');

  // 多个文件里同一天的，拼在一起（后面说的接在后面）
  const byDate = new Map();
  const issues = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const yearFromName = (path.basename(file).match(/\b(19|20)\d{2}\b/) || [])[0];
    const parsed = parseJournal(text, { fallbackYear: yearFromName ? Number(yearFromName) : new Date().getFullYear() });
    for (const issue of parsed.issues) issues.push(`${path.relative(dir, file)}：${issue}`);
    for (const entry of parsed.entries) {
      const prev = byDate.get(entry.date);
      byDate.set(entry.date, {
        body: prev ? `${prev.body}\n\n${entry.body}` : entry.body,
        from: prev ? `${prev.from} + ${path.relative(dir, file)}` : path.relative(dir, file),
      });
    }
  }

  const dates = [...byDate.keys()].sort();
  let imported = 0;
  let merged = 0;
  let skipped = 0;
  const skippedDates = [];

  for (const date of dates) {
    const item = byDate.get(date);
    const exists = vault.read(date).exists;
    if (exists && !opts.merge) {
      skipped++;
      skippedDates.push(date);
      continue;
    }
    if (opts.dryRun) {
      exists ? merged++ : imported++;
      continue;
    }
    if (exists) {
      const current = vault.read(date);
      const body = `${current.body}\n\n${item.body}`.trim();
      vault.write(date, { body, mood: current.mood, weather: current.weather, tags: current.tags });
      merged++;
    } else {
      vault.write(date, { body: item.body, mood: '', weather: '', tags: [] });
      imported++;
    }
  }

  return {
    files: files.length,
    dates: dates.length,
    first: dates[0],
    last: dates[dates.length - 1],
    imported,
    merged,
    skipped,
    skippedDates: skippedDates.slice(0, 30),
    issues: issues.slice(0, 20),
    dryRun: !!opts.dryRun,
  };
}

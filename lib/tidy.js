/* 整理引擎（纯函数，无 IO）
   1) 从正文里认时间（24 小时制，精确到分）
   2) 找出「同一篇里整段被复制了两遍」的重复
   3) 一键排版：中英文之间补空格、全角半角标点统一、去多余空格、压缩空行
   浏览器和 Node 共用同一份：前者挂到 window.Tidy，后者走 module.exports。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tidy = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

const CJK = '\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af';

/* ---------------------------- 时间识别 ---------------------------- */

const CN_NUM = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };

function cnToNum(s) {
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十一') return 11;
  if (s === '十二') return 12;
  if (s === '十') return 10;
  const m = s.match(/^(十)?([零一二三四五六七八九])$/);
  if (m) return (m[1] ? 10 : 0) + CN_NUM[m[2]];
  return null;
}

/** 由「时段 + 小时 + 分钟」算出 24 小时制时间 */
function from12(period, hour, minute) {
  let h = hour;
  if (['下午', '傍晚', '晚上', '夜里', '夜间', '晚'].includes(period)) {
    if (h < 12) h += 12;
  } else if (['凌晨', '早上', '早晨', '上午', '清晨', '半夜'].includes(period)) {
    if (h === 12) h = 0;
  } else if (period === '中午') {
    if (h < 11) h += 12;
  }
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(minute || 0).padStart(2, '0')}`;
}

/**
 * 从正文里找第一个时间，返回 { time: 'HH:MM', line: 行号, raw: 原文片段 }
 * 支持：16:47 / 16：47 / 下午 4 点 30 分 / 晚上十点半 / 凌晨 1 点
 */
function findTime(body) {
  const lines = String(body || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 24 小时制 HH:MM（也容忍全角冒号）
    const m24 = line.match(/(^|[^0-9])([01]?\d|2[0-3])[:：]([0-5]\d)(?![0-9])/);
    if (m24) {
      const h = Number(m24[2]);
      if (h <= 23) {
        return { time: `${String(h).padStart(2, '0')}:${m24[3]}`, line: i, raw: m24[0].trim() };
      }
    }
    // 12 小时制：「下午 4 点」「晚上十点半」「凌晨 1 点 20 分」
    const m12 = line.match(
      /(凌晨|早上|早晨|清晨|上午|中午|下午|傍晚|晚上|夜里|夜间|半夜|晚)\s*([0-9]{1,2}|十[一二]?|[零一二三四五六七八九])\s*[点時时]\s*(半|([0-9]{1,2}|十[一二]?|[零一二三四五六七八九])\s*分?)?/
    );
    if (m12) {
      const hour = cnToNum(m12[2]);
      if (hour !== null && hour >= 0 && hour <= 23) {
        let minute = 0;
        if (m12[3] === '半') minute = 30;
        else if (m12[4]) {
          const mm = cnToNum(m12[4]);
          if (mm !== null && mm >= 0 && mm < 60) minute = mm;
        }
        const t = from12(m12[1], hour, minute);
        if (t) return { time: t, line: i, raw: m12[0].trim() };
      }
    }
  }
  return null;
}

/* ---------------------------- 重复检测 ---------------------------- */

/** 把正文切成「段落块」，每块记住它在原文件里的行范围 */
function splitBlocks(body) {
  const lines = String(body || '').split('\n');
  const blocks = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*$/.test(lines[i])) {
      if (cur) {
        blocks.push(cur);
        cur = null;
      }
      continue;
    }
    if (!cur) cur = { start: i, end: i, lines: [] };
    cur.end = i;
    const t = lines[i].replace(/\s+/g, ' ').trim();
    if (t) cur.lines.push(t);
  }
  if (cur) blocks.push(cur);
  return blocks;
}

const sameBlock = (a, b) =>
  a.lines.length === b.lines.length && a.lines.every((l, k) => l === b.lines[k]);

const blockChars = (b) => b.lines.join('').length;

/**
 * 找「一段连续内容被复制了两遍」：blocks[i..i+n) 与 blocks[j..j+n) 完全相同。
 * 返回最佳匹配（字符数最多），找不到返回 null。
 */
function detectRepeat(body) {
  const blocks = splitBlocks(body);
  if (blocks.length < 4) return null;
  const totalChars = blocks.reduce((n, b) => n + blockChars(b), 0);
  let best = null;

  for (let j = 1; j < blocks.length; j++) {
    // n 从大到小试，先命中就先得长的
    for (let n = Math.min(j, blocks.length - j); n >= 1; n--) {
      const a = blocks.slice(j - n, j);
      const b = blocks.slice(j, j + n);
      if (!a.every((blk, k) => sameBlock(blk, b[k]))) continue;
      const chars = a.reduce((s, x) => s + blockChars(x), 0);
      if (chars < 40) continue;
      if (!best || chars > best.chars) {
        best = {
          dupStartBlock: j,
          dupBlocks: n,
          chars,
          ratio: chars / Math.max(1, totalChars),
          firstLine: a[0].start + 1,
          secondLine: b[0].start + 1,
          startLine: blocks[j].start,
          endLine: blocks[j + n - 1].end,
          preview: a[0].lines.join(' ').slice(0, 60),
        };
      }
      break;
    }
  }
  return best;
}

/** 删掉检测到的第二份（保留第一份），返回新正文 */
function removeRepeat(body, hit) {
  const lines = String(body || '').split('\n');
  let from = hit.startLine;
  let to = hit.endLine;
  // 顺手把后面紧跟的空行一起带走，避免留下两三行空白
  while (to + 1 < lines.length && /^\s*$/.test(lines[to + 1])) to++;
  // 前面如果已经是空行就不用再补
  const before = lines.slice(0, from);
  const after = lines.slice(to + 1);
  let out = before.join('\n');
  if (out && !out.endsWith('\n')) out += '\n';
  out += after.join('\n');
  return out.replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '\n');
}

/* ---------------------------- 一键排版 ---------------------------- */

const FULLWIDTH_DIGIT = /[０-９Ａ-Ｚａ-ｚ]/g;
const toHalf = (c) => {
  const code = c.charCodeAt(0);
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0);
  return c;
};

const PROTECT = (text, store, re, group) => {
  return text.replace(re, (m, ...args) => {
    const hit = group ? args[group - 1] : m;
    store.push(hit);
    return m.replace(hit, `\u0000${store.length - 1}\u0000`);
  });
};

/** 一行内部的排版（已去掉行首缩进） */
function tidyLine(line, opts) {
  let s = line;

  if (opts.halfwidth) {
    s = s.replace(FULLWIDTH_DIGIT, toHalf);
    s = s.replace(/\u3000/g, ' ');
  }

  if (opts.punct) {
    // 中文语境下的半角标点 → 全角
    s = s.replace(/,(?=\s*[\u3000-\u303f\u4e00-\u9fff]|[，。！？；：、」』）])/g, '，');
    s = s.replace(/([\u4e00-\u9fff]),(?=\s|$)/g, '$1，');
    s = s.replace(/\.(?=\s*[\u4e00-\u9fff])/g, '。');
    s = s.replace(/([\u4e00-\u9fff]);/g, '$1；');
    s = s.replace(/([\u4e00-\u9fff]):/g, '$1：');
    s = s.replace(/([\u4e00-\u9fff])!/g, '$1！');
    s = s.replace(/([\u4e00-\u9fff])!([^=])/g, '$1！$2');
    s = s.replace(/([\u4e00-\u9fff])\?/g, '$1？');
    // 括号夹中文 → 全角
    s = s.replace(/\(([^()]*[\u4e00-\u9fff][^()]*)\)/g, '（$1）');
    // 中文之间的空格去掉
    s = s.replace(new RegExp(`([${CJK}])[ \\t]+([${CJK}])`, 'g'), '$1$2');
    // 中文与全角标点之间的空格去掉
    s = s.replace(new RegExp(`([${CJK}])[ \\t]+([，。、；：！？）】」』”])`, 'g'), '$1$2');
    s = s.replace(new RegExp(`([（【「『“])[ \\t]+([${CJK}])`, 'g'), '$1$2');
  }

  if (opts.cjkSpace) {
    // 中文与英文 / 数字之间补一个空格（重复跑两遍，覆盖交替的情况）
    for (let k = 0; k < 2; k++) {
      s = s.replace(new RegExp(`([${CJK}])([A-Za-z0-9])`, 'g'), '$1 $2');
      s = s.replace(new RegExp(`([A-Za-z0-9])([${CJK}])`, 'g'), '$1 $2');
    }
  }

  if (opts.spaces) {
    s = s.replace(/[ \t]{2,}/g, ' ');
    s = s.replace(/[ \t]+$/g, '');
  }

  return s;
}

/**
 * 整理整篇正文。代码块、行内代码、链接地址会被保护起来不动。
 * opts: { cjkSpace, punct, spaces, halfwidth, blankLines }
 */
function tidyText(src, opts = {}) {
  const o = {
    cjkSpace: opts.cjkSpace !== false,
    punct: opts.punct !== false,
    spaces: opts.spaces !== false,
    halfwidth: opts.halfwidth !== false,
    blankLines: opts.blankLines !== false,
  };
  const store = [];
  let s = String(src || '').replace(/\r\n?/g, '\n');

  // 代码块 / 行内代码 / 链接地址整体保护
  s = PROTECT(s, store, /```[\s\S]*?```/g);
  s = PROTECT(s, store, /`[^`\n]+`/g);
  s = PROTECT(s, store, /\]\(([^)]*)\)/g, 1);

  s = s
    .split('\n')
    .map((line) => {
      const indent = (line.match(/^[ \t]*/) || [''])[0];
      let rest = line.slice(indent.length);
      // 列表标记、引用符号保留原样
      const mark = (rest.match(/^([-*+>]|\d+[.)])\s+/) || [''])[0];
      rest = rest.slice(mark.length);
      return indent + mark + tidyLine(rest, o);
    })
    .join('\n');

  if (o.blankLines) {
    s = s.replace(/\n{4,}/g, '\n\n\n');
    s = s.replace(/(\S)\n{3,}(\S)/g, '$1\n\n$2');
  }
  s = s.replace(/[ \t]+\n/g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n');

  // 还原
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i) => store[Number(i)] ?? '');

  s = s.replace(/^\s*\n/, '').replace(/\s+$/, '');
  return s ? s + '\n' : '';
}

return { findTime, from12, detectRepeat, removeRepeat, tidyText, splitBlocks };
});

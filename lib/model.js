'use strict';
/* 日记的文本格式（纯函数，无 IO，网页版与桌面版共用）
   一天一个文件：YAML frontmatter + Markdown 正文 */

function isDateString(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s));
}

function isTimeString(s) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s));
}

function parseFrontmatter(raw) {
  const meta = { mood: '', weather: '', tags: [], time: '' };
  if (!raw.startsWith('---')) {
    return { meta, body: raw };
  }
  const end = raw.indexOf('\n---', 3);
  if (end === -1) return { meta, body: raw };
  const head = raw.slice(3, end);
  // 正文从闭合的 --- 之后开始：跳过这一行的换行和紧跟的空行
  const body = raw.slice(end + 4).replace(/^[\r\n]+/, '');
  for (const line of head.split('\n')) {
    const m = line.match(/^\s*([A-Za-z_]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let value = m[2].trim();
    if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
    if (key === 'tags') {
      meta.tags = value
        .split(/[,，]/)
        .map((t) => t.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else if (key === 'mood' || key === 'weather') {
      meta[key] = value.replace(/^["']|["']$/g, '');
    } else if (key === 'time') {
      const v = value.replace(/^["']|["']$/g, '');
      if (isTimeString(v)) meta.time = v;
    }
  }
  return { meta, body };
}

function serializeEntry(date, data) {
  const tags = (data.tags || []).map((t) => String(t).trim()).filter(Boolean);
  const lines = ['---', `date: ${date}`];
  if (data.mood) lines.push(`mood: ${data.mood}`);
  if (data.weather) lines.push(`weather: ${data.weather}`);
  if (data.time && isTimeString(data.time)) lines.push(`time: ${data.time}`);
  lines.push(tags.length ? `tags: [${tags.join(', ')}]` : 'tags: []');
  lines.push('---', '');
  return lines.join('\n') + '\n' + (data.body || '');
}

function countWords(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latin;
}

function plainText(body) {
  return body
    .replace(/!\[([^\]]*)\]\([^)]*\)(?:\{width=\d+\})?/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[*_`>~#-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { isDateString, isTimeString, parseFrontmatter, serializeEntry, countWords, plainText };

/* 极简、安全的 Markdown 渲染器（无第三方依赖）
   先整体转义 HTML，再做行级 / 行内替换，因此不存在注入脚本的风险。 */
(function () {
  'use strict';

  const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ESCAPE_MAP[c]);
  }

  function safeUrl(url) {
    const u = String(url).trim();
    return /^(https?:|mailto:)/i.test(u) ? u : null;
  }

  function inline(text) {
    const codes = [];
    let out = text.replace(/`([^`]+)`/g, (_m, code) => {
      codes.push(code);
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });

    // 链接 [文字](地址)
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      const href = safeUrl(url);
      return href ? `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>` : label;
    });

    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|\W)\*([^*\n]+)\*(\W|$)/g, '$1<em>$2</em>$3');

    out = out.replace(/\u0000C(\d+)\u0000/g, (_m, i) => '<code>' + codes[Number(i)] + '</code>');
    return out;
  }

  function render(src) {
    const lines = esc(String(src || '').replace(/\r\n?/g, '\n')).split('\n');
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // 代码块
      if (/^```/.test(line)) {
        const lang = line.slice(3).trim();
        i++;
        const buf = [];
        while (i < lines.length && !/^```/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++; // closing fence
        html.push(
          `<pre><code${lang ? ' class="lang-' + esc(lang) + '"' : ''}>${buf.join('\n')}</code></pre>`
        );
        continue;
      }

      if (/^\s*$/.test(line)) {
        i++;
        continue;
      }

      const heading = line.match(/^(#{1,3})\s+(.*)$/);
      if (heading) {
        const level = heading[1].length;
        html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
        i++;
        continue;
      }

      if (/^\s*([-*_])\s*\1\s*\1\s*$/.test(line) || /^---+$/.test(line.trim())) {
        html.push('<hr>');
        i++;
        continue;
      }

      // 引用块
      if (/^&gt;|^>/.test(line)) {
        const buf = [];
        while (i < lines.length && /^&gt;|^>/.test(lines[i])) {
          buf.push(lines[i].replace(/^(&gt;|>)\s?/, ''));
          i++;
        }
        html.push('<blockquote>' + inline(buf.join('<br>')) + '</blockquote>');
        continue;
      }

      // 无序列表
      if (/^\s*[-*+]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          buf.push('<li>' + inline(lines[i].replace(/^\s*[-*+]\s+/, '')) + '</li>');
          i++;
        }
        html.push('<ul>' + buf.join('') + '</ul>');
        continue;
      }

      // 有序列表
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          buf.push('<li>' + inline(lines[i].replace(/^\s*\d+[.)]\s+/, '')) + '</li>');
          i++;
        }
        html.push('<ol>' + buf.join('') + '</ol>');
        continue;
      }

      // 段落
      const buf = [];
      while (
        i < lines.length &&
        !/^\s*$/.test(lines[i]) &&
        !/^(#{1,3})\s+/.test(lines[i]) &&
        !/^```/.test(lines[i]) &&
        !/^&gt;|^>/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i])
      ) {
        buf.push(lines[i]);
        i++;
      }
      html.push('<p>' + inline(buf.join('<br>')) + '</p>');
    }

    return html.join('\n');
  }

  function plain(src) {
    return String(src || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#>*`_~\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  window.MD = { render, plain, esc };
})();

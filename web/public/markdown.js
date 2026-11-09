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

  // 图片地址：仓库里的加密附件、外链、内联 data URI 三种放行
  function safeImg(url) {
    const u = String(url).trim();
    if (/^\/api\/asset\?name=/.test(u)) return u;
    if (/^(https?:|data:image\/)/i.test(u)) return u;
    return null;
  }

  function inline(text, ctx) {
    const codes = [];
    let out = text.replace(/`([^`]+)`/g, (_m, code) => {
      codes.push(code);
      return '\u0000C' + (codes.length - 1) + '\u0000';
    });

    // 图片 ![说明](地址){width=400} —— 没有尺寸就按原始宽度显示，超出被 CSS 限住
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)(?:\{width=(\d+)\})?/g, (m, alt, url, w) => {
      const src = safeImg(url);
      if (!src) return alt;
      const idx = ctx ? ctx.img++ : 0;
      const width = w ? Math.max(80, Math.min(1800, Number(w))) : 0;
      const style = width ? ` style="width:${width}px"` : '';
      return `<span class="md-img" data-img="${idx}" data-w="${width}"><img src="${src}" alt="${alt}" loading="lazy"${style} /><span class="md-img-grip" title="拖动调整宽度"></span></span>`;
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
    const ctx = { img: 0 };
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
        html.push(`<h${level}>${inline(heading[2], ctx)}</h${level}>`);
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
        html.push('<blockquote>' + inline(buf.join('<br>'), ctx) + '</blockquote>');
        continue;
      }

      // 无序列表
      if (/^\s*[-*+]\s+/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          buf.push('<li>' + inline(lines[i].replace(/^\s*[-*+]\s+/, ''), ctx) + '</li>');
          i++;
        }
        html.push('<ul>' + buf.join('') + '</ul>');
        continue;
      }

      // 有序列表（从行首那个数字开始编号，跟 CommonMark 一致）
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const startNum = parseInt(line.match(/^\s*(\d+)/)[1], 10);
        const buf = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
          buf.push('<li>' + inline(lines[i].replace(/^\s*\d+[.)]\s+/, ''), ctx) + '</li>');
          i++;
        }
        const startAttr = startNum && startNum !== 1 ? ` start="${startNum}"` : '';
        html.push('<ol' + startAttr + '>' + buf.join('') + '</ol>');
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
      html.push('<p>' + inline(buf.join('<br>'), ctx) + '</p>');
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

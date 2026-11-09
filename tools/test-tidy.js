'use strict';
/* 整理引擎单测：时间识别 / 重复检测 / 一键排版 */

const { findTime, detectRepeat, removeRepeat, tidyText } = require('../lib/tidy');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  →  ' + JSON.stringify(extra) : ''));
  }
}

console.log('时间识别：');
ok('24 小时制 16:47', findTime('今天\n16:47 开完会')?.time === '16:47', findTime('今天\n16:47 开完会'));
ok('全角冒号 9：05', findTime('9：05 出门')?.time === '09:05', findTime('9：05 出门'));
ok('下午 4 点', findTime('下午 4 点开始写')?.time === '16:00', findTime('下午 4 点开始写'));
ok('晚上十点半', findTime('晚上十点半睡的')?.time === '22:30', findTime('晚上十点半睡的'));
ok('凌晨 1 点 20 分', findTime('凌晨 1 点 20 分')?.time === '01:20', findTime('凌晨 1 点 20 分'));
ok('中午 12 点', findTime('中午 12 点吃饭')?.time === '12:00', findTime('中午 12 点吃饭'));
ok('没有时间返回 null', findTime('今天什么也没写') === null);
ok('25:00 不算时间', findTime('25:00') === null, findTime('25:00'));

console.log('重复检测：');
const dup =
  '早上起床，读了二十页书。\n\n' +
  '中午和朋友吃饭，聊到下午三点。\n\n' +
  '晚上写了一会儿代码，把导入逻辑理清楚了。\n\n' +
  '早上起床，读了二十页书。\n\n' +
  '中午和朋友吃饭，聊到下午三点。\n\n' +
  '晚上写了一会儿代码，把导入逻辑理清楚了。';
const hit = detectRepeat(dup);
ok('整段复制两遍能被认出来', !!hit, hit);
ok('重复占比接近一半', hit && hit.ratio > 0.4, hit && hit.ratio);
const once = removeRepeat(dup, hit);
ok('删掉后只剩一份', once.trim().split('\n\n').length === 3, once);

const normal = '第一段\n\n第二段完全不同的内容\n\n第三段也不一样的内容\n\n第四段';
ok('正常日记不误判', detectRepeat(normal) === null, detectRepeat(normal));

const short = '很短一段\n\n很短一段';
ok('太短的两句不当作重复', detectRepeat(short) === null, detectRepeat(short));

console.log('一键排版：');
ok('中英文之间补空格', tidyText('我用MacBook写日记') === '我用 MacBook 写日记\n', tidyText('我用MacBook写日记'));
ok('中文逗号转全角', tidyText('第一,第二') === '第一，第二\n', tidyText('第一,第二'));
ok('全角数字转半角', tidyText('２０２６年') === '2026 年\n', tidyText('２０２６年'));
ok('中文之间多余空格去掉', tidyText('今天  很好') === '今天很好\n', tidyText('今天  很好'));
ok('代码块原样保留', tidyText('看这段：\n```\nconst a=1;   // 别动\n```\n结束').includes('const a=1;   // 别动'));
ok('行内代码原样保留', tidyText('跑 `npm  test` 就行').includes('`npm  test`'));
ok('链接地址不被破坏', tidyText('看[这里](https://a.com/x?y=1)').includes('(https://a.com/x?y=1)'));
ok('连续空行压缩', tidyText('A\n\n\n\n\nB') === 'A\n\nB\n', tidyText('A\n\n\n\n\nB'));
ok('列表标记保留', tidyText('- 第一项\n- 第二项').startsWith('- 第一项'));

console.log(`\n  通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);

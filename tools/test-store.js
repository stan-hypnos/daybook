'use strict';
/* 仓库逻辑的自测：node tools/test-store.js */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../lib/store');
const model = require('../lib/model');

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}
async function okAsync(name, fn) {
  await fn();
  passed++;
  console.log('  ✓ ' + name);
}

const vault = path.join(os.tmpdir(), 'daybook-test-' + Date.now());
fs.mkdirSync(vault, { recursive: true });
store.setVault(vault);

// 任何退出路径都把临时仓库删掉，不在系统里留测试残留。
// 需要留现场排查时：DAYBOOK_KEEP_TEST_DIR=1 node tools/test-store.js
process.on('exit', () => {
  if (process.env.DAYBOOK_KEEP_TEST_DIR === '1') return;
  try {
    fs.rmSync(vault, { recursive: true, force: true });
  } catch {}
});

console.log('序列化 / 解析往返：');
ok('正文与元信息原样往返', () => {
  const data = { mood: '平静', weather: '晴', tags: ['工作', '读书'], body: '第一段。\n\n第二段，带 **粗体**。\n' };
  const raw = model.serializeEntry('2026-11-06', data);
  const back = model.parseFrontmatter(raw);
  assert.strictEqual(back.meta.mood, '平静');
  assert.strictEqual(back.meta.weather, '晴');
  assert.deepStrictEqual(back.meta.tags, ['工作', '读书']);
  assert.strictEqual(back.body, data.body);
});

ok('空标签 / 空正文', () => {
  const raw = model.serializeEntry('2026-11-07', { mood: '', weather: '', tags: [], body: '' });
  const back = model.parseFrontmatter(raw);
  assert.deepStrictEqual(back.meta.tags, []);
  assert.strictEqual(back.body.trim(), '');
});

ok('正文里出现分隔线 --- 不会破坏解析', () => {
  const body = '上半段\n\n---\n\n下半段\n';
  const raw = model.serializeEntry('2026-11-08', { tags: [], body });
  assert.strictEqual(model.parseFrontmatter(raw).body, body);
});

ok('没有 frontmatter 的纯 Markdown 也能读', () => {
  const back = model.parseFrontmatter('# 随手写的\n\n正文。');
  assert.strictEqual(back.meta.tags.length, 0);
  assert.strictEqual(back.body, '# 随手写的\n\n正文。');
});

console.log('字数统计：');
ok('中文按字、英文按词', () => {
  assert.strictEqual(model.countWords('今天很好'), 4);
  assert.strictEqual(model.countWords('hello world'), 2);
  assert.strictEqual(model.countWords('今天 hello 世界'), 5);
  assert.strictEqual(model.countWords(''), 0);
});

console.log('磁盘读写：');
(async () => {
  await okAsync('写入 → 读取一致，目录按年份创建', async () => {
    const body = '今天写了一段。\n\n- 一条列表\n';
    const res = await store.writeEntry('2026-11-06', { mood: '开心', weather: '晴', tags: ['生活'], body });
    assert.ok(res.ok);
    assert.strictEqual(res.path, path.join(vault, '2026', '2026-11-06.md'));
    const back = await store.readEntry('2026-11-06');
    assert.strictEqual(back.body, body);
    assert.strictEqual(back.mood, '开心');
    assert.deepStrictEqual(back.tags, ['生活']);
    assert.ok(back.exists);
  });

  await okAsync('写入是原子的（不留 .tmp 残文件）', async () => {
    await store.writeEntry('2026-11-07', { tags: [], body: 'x' });
    const leftovers = fs
      .readdirSync(path.join(vault, '2026'))
      .filter((n) => n.includes('.tmp-'));
    assert.strictEqual(leftovers.length, 0);
  });

  await okAsync('不存在的日期返回空条目', async () => {
    const back = await store.readEntry('2020-01-01');
    assert.strictEqual(back.exists, false);
    assert.strictEqual(back.body, '');
  });

  await okAsync('覆盖写入不会重复 frontmatter', async () => {
    await store.writeEntry('2026-11-06', { mood: '平静', tags: [], body: '改过的内容' });
    const raw = fs.readFileSync(path.join(vault, '2026', '2026-11-06.md'), 'utf8');
    assert.strictEqual((raw.match(/^---$/gm) || []).length, 2);
    assert.strictEqual(model.parseFrontmatter(raw).body, '改过的内容');
  });

  console.log('列表 / 搜索：');
  fs.mkdirSync(path.join(vault, '2025'), { recursive: true });
  fs.writeFileSync(path.join(vault, '2025', '2025-12-31.md'), '---\ndate: 2025-12-31\n---\n\n去年的最后一天。\n');

  await okAsync('列表按日期倒序，冲突副本不混进列表', async () => {
    fs.writeFileSync(
      path.join(vault, '2026', '2026-11-06.sync-conflict-20261106-120000-ABCDEFG.md'),
      '---\ndate: 2026-11-06\n---\n\n冲突的那一版\n'
    );
    const items = await store.listEntries();
    assert.deepStrictEqual(items.map((i) => i.date), ['2026-11-07', '2026-11-06', '2025-12-31']);
    const conflicts = await store.findConflicts();
    assert.strictEqual(conflicts.length, 1);
    assert.ok(conflicts[0].includes('.sync-conflict-'));
  });

  await okAsync('全文搜索命中正文与标签', async () => {
    const hits = await store.searchEntries('去年');
    assert.strictEqual(hits.length, 1);
    assert.strictEqual(hits[0].date, '2025-12-31');
    const hits2 = await store.searchEntries('改过');
    assert.strictEqual(hits2.length, 1);
    const hits3 = await store.searchEntries('不存在的词');
    assert.strictEqual(hits3.length, 0);
  });

  await okAsync('摘要去掉 Markdown 记号', async () => {
    const items = await store.listEntries();
    const today = items.find((i) => i.date === '2026-11-07');
    assert.strictEqual(today.preview.includes('#'), false);
  });

  fs.rmSync(vault, { recursive: true, force: true });
  console.log(`\n全部通过：${passed} 项`);
})().catch((err) => {
  console.error('\n✗ 失败：', err.message);
  fs.rmSync(vault, { recursive: true, force: true });
  process.exit(1);
});

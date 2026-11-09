'use strict';
/* 导入解析与落库：node tools/test-import.js */

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { parseJournal, importFromDir } = require('../lib/import-md');
const { EncryptedVault } = require('../lib/vault');

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    fn();
    pass++;
    console.log('  ✓ ' + name);
  } catch (err) {
    fail++;
    console.log('  ✗ ' + name + '\n      ' + err.message);
  }
}

console.log('解析：');

check('年月分组 + 日标题，年份从前文继承', () => {
  const r = parseJournal('## 2025 年 12 月\n### 12 月 10 日\n第一天\n## 1 月\n### 1 月 2 日 周五\n第二天\n', { fallbackYear: 2026 });
  assert.deepStrictEqual(r.entries.map((e) => e.date), ['2025-12-10', '2026-01-02']);
  assert.strictEqual(r.entries[1].body, '第二天');
});

check('日期直接写成二级标题也能认', () => {
  const r = parseJournal('## 8 月 15 日 16:47 周六\n正文\n', { fallbackYear: 2026 });
  assert.strictEqual(r.entries[0].date, '2026-08-15');
  assert.ok(r.entries[0].body.includes('16:47'));
});

check('同一天早晚两节合并，时间信息保留、星期几丢掉', () => {
  const r = parseJournal('## 2 月\n### 2 月 9 日凌晨 周一\n早上写的\n### 2 月 9 日下午 周一\n下午写的\n', { fallbackYear: 2026 });
  assert.strictEqual(r.entries.length, 1);
  const body = r.entries[0].body;
  assert.ok(body.includes('早上写的') && body.includes('下午写的'));
  assert.ok(body.includes('凌晨') && body.includes('下午'));
  assert.ok(!body.includes('周一'));
});

check('正文里的非日期标题留在正文里', () => {
  const r = parseJournal('## 3 月\n### 3 月 1 日\n## 小标题\n内容\n', { fallbackYear: 2026 });
  assert.ok(r.entries[0].body.includes('## 小标题'));
});

check('不存在的日期被跳过并记录', () => {
  const r = parseJournal('### 2 月 30 日\n不该存在\n### 3 月 5 日\n正常\n', { fallbackYear: 2026 });
  assert.deepStrictEqual(r.entries.map((e) => e.date), ['2026-03-05']);
  assert.ok(r.issues[0].includes('2 月 30 日'));
});

console.log('\n落库：');

const root = path.join(os.tmpdir(), 'daybook-import-test-' + Date.now());
const vaultDir = path.join(root, 'vault');
const srcDir = path.join(root, 'src');
fs.mkdirSync(vaultDir, { recursive: true });
fs.mkdirSync(path.join(srcDir, '记录'), { recursive: true });
fs.writeFileSync(
  path.join(srcDir, '记录', '2026.md'),
  '## 2025 年 12 月\n### 12 月 10 日\n旧的一年\n## 1 月\n### 1 月 2 日\n新的一年\n',
  'utf8'
);
fs.writeFileSync(path.join(srcDir, '2025.md'), '## 2025 年 12 月\n### 12 月 31 日\n最后一天\n', 'utf8');

const vault = new EncryptedVault(vaultDir);
vault.setup('test-123456');

check('扫到两个文件，写进加密仓库', () => {
  const r = importFromDir(srcDir, vault, {});
  assert.strictEqual(r.files, 2);
  assert.strictEqual(r.dates, 3);
  assert.strictEqual(r.imported, 3);
  assert.strictEqual(vault.read('2025-12-10').body, '旧的一年');
  assert.strictEqual(vault.read('2025-12-31').body, '最后一天');
});

check('磁盘上只有密文，没有明文', () => {
  const files = [];
  (function walk(d) {
    for (const n of fs.readdirSync(d)) {
      const full = path.join(d, n);
      fs.statSync(full).isDirectory() ? walk(full) : files.push(full);
    }
  })(vaultDir);
  const entryFiles = files.filter((f) => f.endsWith('.md.enc'));
  assert.strictEqual(entryFiles.length, 3);
  assert.ok(entryFiles.every((f) => !fs.readFileSync(f, 'utf8').includes('旧的一年')));
});

check('再导一次默认全跳过，不乱覆盖', () => {
  const r = importFromDir(srcDir, vault, {});
  assert.strictEqual(r.imported, 0);
  assert.strictEqual(r.skipped, 3);
  assert.strictEqual(vault.read('2025-12-10').body, '旧的一年');
});

check('勾选拼接时追加到已有正文后面', () => {
  const r = importFromDir(srcDir, vault, { merge: true });
  assert.strictEqual(r.merged, 3);
  const body = vault.read('2025-12-10').body;
  assert.ok(body.startsWith('旧的一年'));
  assert.ok(body.includes('旧的一年\n\n旧的一年'));
});

check('相对路径被拒绝', () => {
  assert.throws(() => importFromDir('src', vault, {}), /绝对路径/);
});

check('不存在的路径被拒绝', () => {
  assert.throws(() => importFromDir('/nope/nope/nope', vault, {}), /不存在/);
});

fs.rmSync(root, { recursive: true, force: true });
console.log('');
console.log(`  通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);

'use strict';
/* 加密仓库单测：node tools/test-vault.js */

const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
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

const root = path.join(os.tmpdir(), 'daybook-vault-test-' + Date.now());
const vaultDir = path.join(root, 'vault');
fs.mkdirSync(path.join(vaultDir, '2026'), { recursive: true });

// 先放一篇「历史明文」，验证首次设密码时会被自动加密归档
fs.writeFileSync(
  path.join(vaultDir, '2026', '2026-11-05.md'),
  '---\ndate: 2026-11-05\nmood: 平静\ntags: [旧日记]\n---\n\n这是设密码之前就存在的明文。\n',
  'utf8'
);

const vault = new EncryptedVault(vaultDir);
const PASSWORD = 'test-pass-123';

check('未初始化', () => assert.strictEqual(vault.isInitialized(), false));

check('密码太短被拒', () => {
  assert.throws(() => vault.setup('123'), /至少 6 位/);
});

check('首次设置密码并导入明文', () => {
  const imported = vault.setup(PASSWORD);
  assert.strictEqual(imported, 1);
  assert.strictEqual(vault.isInitialized(), true);
  assert.strictEqual(vault.isUnlocked(), true);
});

check('config.json 结构正确', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(vaultDir, '.daybook', 'config.json'), 'utf8'));
  assert.strictEqual(cfg.v, 1);
  assert.ok(cfg.salt.length > 10);
  assert.ok(cfg.wrap && cfg.wrap.iv && cfg.wrap.tag && cfg.wrap.data);
  // config 里不能出现密码或主密钥明文
  assert.strictEqual(cfg.password, undefined);
  assert.strictEqual(cfg.key, undefined);
});

check('仓库里已无明文 .md 文件', () => {
  const walk = (dir, out = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!ent.name.startsWith('.')) walk(full, out);
      } else out.push(full);
    }
    return out;
  };
  const plain = walk(vaultDir).filter((f) => f.endsWith('.md'));
  assert.deepStrictEqual(plain, []);
});

check('导入的旧日记可读回原文', () => {
  const entry = vault.read('2026-11-05');
  assert.strictEqual(entry.exists, true);
  assert.strictEqual(entry.mood, '平静');
  assert.deepStrictEqual(entry.tags, ['旧日记']);
  assert.ok(entry.body.includes('这是设密码之前就存在的明文。'));
});

check('锁定后不能读取', () => {
  vault.lock();
  assert.strictEqual(vault.isUnlocked(), false);
  assert.throws(() => vault.read('2026-11-05'), /解锁/);
});

check('错误密码解锁失败', () => {
  assert.throws(() => vault.unlock('wrong-pass'), /密码不对/);
  assert.strictEqual(vault.isUnlocked(), false);
});

check('正确密码解锁成功', () => {
  assert.strictEqual(vault.unlock(PASSWORD), true);
  assert.strictEqual(vault.isUnlocked(), true);
});

check('写入新日记并读回', () => {
  const res = vault.write('2026-11-06', {
    mood: '开心',
    weather: '晴',
    tags: ['测试', '加密'],
    body: '# 今天\n\n写了新的加密日记。',
  });
  assert.ok(res.mtime > 0);
  const entry = vault.read('2026-11-06');
  assert.strictEqual(entry.mood, '开心');
  assert.strictEqual(entry.weather, '晴');
  assert.deepStrictEqual(entry.tags, ['测试', '加密']);
  assert.ok(entry.body.includes('写了新的加密日记。'));
});

check('磁盘上确实是密文', () => {
  const file = path.join(vaultDir, '2026', '2026-11-06.md.enc');
  const raw = fs.readFileSync(file, 'utf8');
  const env = JSON.parse(raw);
  assert.ok(env.iv && env.tag && env.data);
  assert.ok(!raw.includes('写了新的加密日记'), '明文泄漏到磁盘了');
  assert.ok(!raw.includes('开心'), '情绪字段没加密');
});

check('列表返回条目与 hash', () => {
  const list = vault.list();
  assert.strictEqual(list.items.length, 2);
  assert.strictEqual(list.items[0].date, '2026-11-06'); // 倒序
  assert.ok(list.hash.length === 40);
  assert.deepStrictEqual(list.conflicts, []);
});

check('搜索命中正文', () => {
  const hits = vault.search('加密日记');
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].date, '2026-11-06');
});

check('陈旧 mtime 写入触发冲突', () => {
  const stale = 1;
  assert.throws(() => vault.write('2026-11-06', { body: '覆盖' }, stale), /别处被改过/);
});

check('用正确 mtime 写入通过', () => {
  const current = vault.read('2026-11-06').mtime;
  const res = vault.write('2026-11-06', { mood: '开心', tags: ['测试'], body: '改了一版。' }, current);
  assert.ok(res.mtime > 0);
  assert.ok(vault.read('2026-11-06').body.includes('改了一版。'));
});

check('导出明文到仓库外的目录', () => {
  const out = path.join(root, 'export');
  const res = vault.exportPlaintext(out);
  assert.strictEqual(res.count, 2);
  const file = path.join(out, '2026', '2026-11-06.md');
  assert.ok(fs.existsSync(file));
  assert.ok(fs.readFileSync(file, 'utf8').includes('改了一版。'));
});

check('同一天可以写第二篇，编号自动递增', () => {
  assert.strictEqual(vault.nextIdFor('2026-11-06'), '2026-11-06-2');
  const id2 = vault.nextIdFor('2026-11-06');
  vault.write(id2, { mood: '平静', body: '今天第二篇，完全不一样的内容。' }, 0);
  assert.strictEqual(vault.read(id2).body, '今天第二篇，完全不一样的内容。');
  assert.strictEqual(vault.read(id2).date, '2026-11-06');
  assert.strictEqual(vault.read(id2).seq, 2);
  // 第一篇没被动过
  assert.ok(vault.read('2026-11-06').body.includes('改了一版。'));
  // 列表里同一天两篇，序号 1、2
  const same = vault.list().items.filter((i) => i.date === '2026-11-06');
  assert.deepStrictEqual(same.map((i) => i.seq), [1, 2]);
  assert.strictEqual(same[1].id, '2026-11-06-2');
  // 再下一篇顺延到 3
  assert.strictEqual(vault.nextIdFor('2026-11-06'), '2026-11-06-3');
  assert.ok(fs.existsSync(path.join(vaultDir, '2026', '2026-11-06-2.md.enc')));
});

check('改密码：旧密码失效、新密码可用、日记不受影响', () => {
  vault.changePassword(PASSWORD, 'new-pass-456');
  const fresh = new EncryptedVault(vaultDir);
  assert.throws(() => fresh.unlock(PASSWORD), /密码不对/);
  assert.strictEqual(fresh.unlock('new-pass-456'), true);
  assert.ok(fresh.read('2026-11-06').body.includes('改了一版。'));
});

check('删除进废纸篓而非真删', () => {
  const v = new EncryptedVault(vaultDir);
  v.unlock('new-pass-456');
  v.remove('2026-11-06');
  assert.strictEqual(v.read('2026-11-06').exists, false);
  const trash = fs.readdirSync(path.join(vaultDir, '.daybook', 'trash'));
  assert.strictEqual(trash.length, 1);
  assert.ok(trash[0].includes('2026-11-06'));
});

check('篡改密文会被识别（GCM 认证失败）', () => {
  const file = path.join(vaultDir, '2026', '2026-11-05.md.enc');
  const env = JSON.parse(fs.readFileSync(file, 'utf8'));
  env.data = Buffer.from('tampered').toString('base64');
  fs.writeFileSync(file, JSON.stringify(env), 'utf8');

  const v = new EncryptedVault(vaultDir);
  v.unlock('new-pass-456');
  const list = v.list();
  assert.ok(list.conflicts.some((c) => c.includes('2026-11-05')));
  assert.throws(() => v.read('2026-11-05'), /解不开/);
});

console.log('');
console.log(`  通过 ${pass} 项，失败 ${fail} 项`);

// 自清理：默认删掉临时目录，别把测试仓库留在系统里。
// 需要留现场排查时：DAYBOOK_KEEP_TEST_DIR=1 node tools/test-vault.js
if (process.env.DAYBOOK_KEEP_TEST_DIR === '1') {
  console.log(`  测试目录（保留）：${root}`);
} else {
  fs.rmSync(root, { recursive: true, force: true });
  console.log('  测试目录已清理');
}
process.exit(fail ? 1 : 0);

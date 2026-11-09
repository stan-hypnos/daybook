#!/usr/bin/env node
/* 一次性的历史日记整理工具（网页上的「整理」按钮已经撤掉了，这条命令留着备用）

   用法：
     DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js scan time
     DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js scan dup
     DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js apply time
     DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js apply dup

   scan 只看不动；apply 会先把整个库的密文备份到 .daybook/backup-*，再改。

   想指定库的位置：DAYBOOK_VAULT=/path/to/vault
*/

const path = require('path');
const vaultLib = require('../lib/vault');
const tidy = require('../lib/tidy');

const vaultDir =
  process.env.DAYBOOK_VAULT || path.join(process.env.HOME || process.cwd(), 'Documents', 'DiaryVault');
const password = process.env.DAYBOOK_PASSWORD || '';

const action = (process.argv[2] || '').toLowerCase();
const kind = (process.argv[3] || '').toLowerCase();

function usage() {
  console.log('用法：DAYBOOK_PASSWORD=密码 node tools/tidy-once.js <scan|apply> <time|dup>');
}

async function main() {
  if (!['scan', 'apply'].includes(action) || !['time', 'dup'].includes(kind)) {
    usage();
    process.exit(1);
  }
  if (!password) {
    console.error('先设置 DAYBOOK_PASSWORD 环境变量（你的日记库密码）。');
    process.exit(1);
  }

  const vault = new vaultLib.EncryptedVault(vaultDir);
  if (!vault.isInitialized()) {
    console.error('这个目录还不是日课日记库：' + vaultDir);
    process.exit(1);
  }
  vault.unlock(password);
  const entries = vault.readAll();
  console.log(`库：${vaultDir}｜共 ${entries.length} 篇\n`);

  if (kind === 'time') {
    const found = [];
    for (const e of entries) {
      if (e.meta.time) continue;
      const hit = tidy.findTime(e.body);
      if (hit) found.push({ date: e.date, ...hit });
    }
    if (!found.length) {
      console.log('没有能从正文里认出时间的篇目。');
    } else {
      console.log(`能从正文认出时间：${found.length} 篇`);
      found.forEach((f) => console.log(`  ${f.date}  ${f.time}   来自第 ${f.line + 1} 行「${f.raw}」`));
    }
    if (action === 'apply' && found.length) {
      const backup = vault.backupAll('timestamps');
      let updated = 0;
      for (const f of found) {
        const e = entries.find((x) => x.date === f.date);
        vault.write(f.date, { ...e.meta, time: f.time, body: e.body }, 0);
        updated++;
      }
      console.log(`\n已补 ${updated} 篇。备份：${backup.dir}`);
    }
    return;
  }

  const hits = [];
  for (const e of entries) {
    const hit = tidy.detectRepeat(e.body);
    if (hit) hits.push({ date: e.date, body: e.body, meta: e.meta, ...hit });
  }
  if (!hits.length) {
    console.log('没发现整段复制两遍的篇目。');
    return;
  }
  console.log(`发现重复内容：${hits.length} 篇`);
  hits.forEach((h) =>
    console.log(
      `  ${h.date}  ${h.chars} 字（${Math.round(h.ratio * 100)}%）  第 ${h.secondLine} 行起重复了第 ${h.firstLine} 行那段「${h.preview}…」`
    )
  );
  if (action === 'apply') {
    const backup = vault.backupAll('dedupe');
    let updated = 0;
    let saved = 0;
    for (const h of hits) {
      const next = tidy.removeRepeat(h.body, h);
      if (next.trim() === h.body.trim()) continue;
      vault.write(h.date, { ...h.meta, body: next }, 0);
      updated++;
      saved += h.chars;
    }
    console.log(`\n已处理 ${updated} 篇，删掉 ${saved} 字重复内容。备份：${backup.dir}`);
  } else {
    console.log('\n这次只是扫描。确认没问题后再跑 apply。');
  }
}

main().catch((err) => {
  console.error('出错了：' + (err && err.message ? err.message : err));
  process.exit(1);
});

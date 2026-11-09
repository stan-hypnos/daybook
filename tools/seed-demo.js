'use strict';
// 生成一份演示日记数据，用于试跑 / 截图： node tools/seed-demo.js [目标目录]
const fs = require('fs');
const path = require('path');
const os = require('os');

const target = process.argv[2] || path.join(os.tmpdir(), 'daybook-demo');

const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function write(date, { mood = '', weather = '', tags = [], body = '' }) {
  const dir = path.join(target, date.slice(0, 4));
  fs.mkdirSync(dir, { recursive: true });
  const head = [
    '---',
    `date: ${date}`,
    ...(mood ? [`mood: ${mood}`] : []),
    ...(weather ? [`weather: ${weather}`] : []),
    `tags: [${tags.join(', ')}]`,
    '---',
    '',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, `${date}.md`), head + body, 'utf8');
}

const today = new Date();
const back = (n) => {
  const d = new Date(today);
  d.setDate(d.getDate() - n);
  return fmt(d);
};

write(today.toISOString().slice(0, 10), {
  mood: '平静',
  weather: '晴',
  tags: ['工作', '读书'],
  body: `## 早上

七点醒，天还没亮透。煮了一壶手冲，坐在窗边把《深度工作》最后一章读完，
讲的是**注意力残留**——切换任务之后，上一件事还会占着一部分脑子。

> 你把注意力给谁，你就是谁。

## 白天

- 和产品对完日记工具的需求，砍掉了三个「以后再说」的功能
- 写完全天的工作总结，比预想的短
- 下午三点和团队过了下周排期

## 晚上

跑了五公里，配速 5'40。回家路上买了两个橘子。` });

write(back(1), {
  mood: '充实',
  weather: '多云',
  tags: ['工作'],
  body: `今天把同步方案定了：文件放本地，用 Syncthing 在两台机器间直连，
不经过任何云盘。\n\n- Markdown 存盘，换任何编辑器都能读\n- 冲突由用户手动合并，绝不静默覆盖\n- 目录结构按年份分文件夹，十年也不会乱` });

write(back(2), {
  mood: '疲惫',
  weather: '雨',
  tags: ['生活'],
  body: `下雨，一整天没出门。晚上把冰箱清了，煮了锅番茄牛腩。
睡得早，十点半。` });

write(back(3), {
  mood: '开心',
  weather: '晴',
  tags: ['生活', '朋友'],
  body: `和老周在中环喝咖啡，聊了两个小时他准备辞职去做独立开发的事。

聊到最后我说：**先做三个月再说，别一次押上全部。**

他笑了，说这话听着像你劝自己。` });

write(back(6), {
  mood: '焦虑',
  weather: '阴',
  tags: ['工作'],
  body: `需求评审被推翻了一版，白做两天。

复盘：问题不在方案，在于一开始没确认「谁做决策」。` });

write(back(9), {
  mood: '',
  weather: '',
  tags: [],
  body: `随手记的一条。` });

console.log('demo vault written to', target);

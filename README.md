# 日课 · 加密日记（网页版）

浏览器当界面，本机一个小服务负责读写磁盘。日记**以密文落盘**（AES-256-GCM），第一次打开设一个密码，之后每次打开都要解锁。
Mac 和 Windows 跑的是同一套代码：双击一个脚本就能用，改界面改完刷新浏览器即可生效，不用打包、不用重装。

## 它长什么样

![首次设置密码](screenshots/web-first-setup.png)

![浅色 · 编辑模式](screenshots/web-light.png)

![深色 · 预览模式](screenshots/web-dark-preview.png)

## 三十秒上手

1. 装 [Node.js](https://nodejs.org)（选 LTS 版本，装一次就够了）
2. **双击桌面的 `Daybook.command`**（或 `~/Documents/Daybook/start.command`）
3. 浏览器会自动打开 `http://127.0.0.1:7788`，第一次让你设密码（至少 6 位）
4. 开始写。关掉那个终端窗口 = 服务停止，日记已经随时存好了

再双击一次不会开第二个实例：脚本发现服务已经在跑，直接帮你打开页面就结束。

> 密码就是钥匙，**没有找回渠道**。忘了密码，密文就解不开。设密码的时候顺手记进密码管理器。

## 文件都在哪

| 东西 | 位置 |
| --- | --- |
| 应用本体（改这里） | `~/Documents/Daybook/` |
| 一键启动（桌面） | `~/Desktop/Daybook.command` |
| 一键启动（应用目录） | `~/Documents/Daybook/start.command` |
| 局域网启动 | `~/Documents/Daybook/start-lan.command` |
| 你的日记 | `~/Documents/DiaryVault/` |
| 导出/备份 | `~/Documents/Daybook-export-<时间戳>/` |

Windows 那边把整个 `Daybook` 文件夹放到任一处，双击里面的 `start.bat` 即可（同样会自动打开浏览器）。

## 加密是怎么做的

信封加密，两层钥匙：

```
密码 ──scrypt(N=32768,r=8,p=1)──> KEK ──包裹──> 主密钥（32 字节，随机生成，从不上盘明文）
                                                    │
                                          直接加密每一个日记文件
```

- 日记文件：`DiaryVault/2026/2026-11-07.md.enc`，内容是 `{"v":1,"iv":...,"tag":...,"data":...}`
- 密钥文件：`DiaryVault/.daybook/config.json`，只存盐和被 KEK 包裹后的主密钥
- 改密码只重写 config.json，**不碰任何日记文件**，所以瞬间完成
- 密码对不对，靠 GCM 认证判断，不用另存哈希
- 首次设密码时，如果文件夹里已有明文 `.md`，会自动加密并归档原件到 `.daybook/plaintext-archive/<时间戳>/`
- 删除是移到 `.daybook/trash/`，不真删

仓库里除了 `.daybook/` 之外，看不到任何可读内容——这一条有单测盯着（`tools/test-vault.js` 会验磁盘上是否泄漏明文）。

**边界要清楚**：这挡的是「文件被拷走、网盘同步泄漏、电脑丢了」。挡不住「有人在你解锁状态下用你的浏览器」。所以离开电脑前点一下左下角「锁定」。

## 数据在哪

```
~/Documents/DiaryVault/            默认位置，可用 DAYBOOK_VAULT 环境变量改
├── .daybook/
│   ├── config.json                盐 + 包裹后的主密钥
│   ├── trash/                     删除的日记（密文）
│   └── plaintext-archive/         首次加密时归档的旧明文
├── 2025/
│   └── 2025-12-31.md.enc
└── 2026/
    └── 2026-11-07.md.enc
```

想拿明文做备份 / 迁移：界面左下角「导出明文」，会输出到 `~/Documents/Daybook-export-<时间戳>/`，按年份分目录的普通 `.md`。导出目录**故意不放在仓库里**，免得明文又被同步出去。

## 左栏怎么翻

按「年 → 月」两级折叠：

- 最近一年（当前年份）默认展开，更早的年份默认收起
- 展开的年份里，最上面那个月默认展开，其余月份收起
- 点年或月那一行就能展开／收起，数字是那一组里有几篇
- 你的开合状态记在浏览器里，下次打开还是原样
- 搜索时自动平铺结果，不被折叠挡住
- 点某一天时，它所在的年、月会自动展开，不会出现「点了看不见」



左下角「导入」：填一个文件夹的绝对路径，服务会读这个文件夹下所有 `.md`（含子目录），把你那种「按月分节、按日分小标题」的流水账拆成一天一篇，加密写进仓库。**原始文件只读不改。**

识别规则：

| 你原来的写法 | 会被识别成 |
| --- | --- |
| `## 2025 年 12 月` + `### 12 月 10 日` | 2025-12-10（年份继承上面的年月） |
| 只写 `## 1 月`，后面接 `### 1 月 2 日` | 2026-01-02（从 12 月转到 1 月自动跨年） |
| `## 8 月 15 日 16:47 周六` | 2026-08-15，`16:47` 保留在正文里 |
| 同一天有「凌晨」「下午」两节 | 合并成一篇，两个时间标签都留在正文 |
| 2 月 30 日这种不存在的日期 | 跳过，并在结果里提示 |

已存在的日期默认**跳过不覆盖**；勾上「改成拼接」才会追加到已有正文后面。导入完再点一次是安全的。

图片（`![[Pasted image ....png]]`）和 Obsidian 双链不会自动迁过来，会以原文留在正文里。要图的话手工处理。

## 改界面、加功能

这才是这套结构的意义：

| 想改什么 | 改哪个文件 | 怎么生效 |
| --- | --- | --- |
| 配色、间距、字体 | `web/public/style.css` | 存盘后刷新浏览器 |
| 界面布局、按钮 | `web/public/index.html` | 刷新 |
| 交互逻辑、自动保存、搜索 | `web/public/app.js` | 刷新 |
| Markdown 渲染规则 | `web/public/markdown.js` | 刷新 |
| 读写磁盘 / 接口 / 加密 | `web/server.js`、`lib/vault.js` | 重启服务（Ctrl+C 再双击脚本） |
| 文本格式（frontmatter、字数） | `lib/model.js` | 桌面版和网页版共用这一份 |

不需要 `npm install`，不需要构建，没有 node_modules 依赖——服务器只用 Node 内置模块。

## 两台电脑怎么同步

两条路子，选一条：

### A. 只用 Mac 存日记，Windows 用浏览器连过来（推荐，零同步配置）

1. Mac 上两机在同一局域网，双击 `start-lan.command`（Windows 端用 `start-lan.bat` 亦可）
2. 终端会打印 `局域网地址：http://192.168.x.x:7788`
3. Windows 上浏览器打开那个地址，输密码即可

不在同一局域网时用 [Tailscale](https://tailscale.com) 组一个虚拟局域网，两台都装上登录同一账号，然后在 Mac 上 `start-lan.command`，Windows 用 Tailscale 分到的 IP 访问。

代价：Mac 没开机或服务没启动时，Windows 打不开；断网也写不了。

### B. 两台各跑一份服务，日记文件夹用 Syncthing 同步

1. 两台都装 [Syncthing](https://syncthing.net)（独立开源程序，不是本项目的依赖）
2. Mac 上把 `~/Documents/DiaryVault` 加为共享文件夹，Windows 上接受共享，落到比如 `D:\DiaryVault`
3. Windows 端设环境变量 `DAYBOOK_VAULT=D:\DiaryVault` 再启动 `start.bat`
4. 两台都用**同一个密码**？不必——但两边是各自独立的 `config.json`，主密钥不同，所以：
   - **正确做法**：只在一台设密码，设好后再让 Syncthing 同步整个文件夹（含 `.daybook/config.json`），另一台拿到同一份 config 就能用同一密码解锁
   - 如果各设各的密码，两边的 `.daybook/config.json` 会互相覆盖，最后只有一边能解开

代价：可离线写，但要配 Syncthing；两边同时改同一天仍可能产生 `.sync-conflict` 副本（界面顶部会提示，不会静默覆盖）。

> 冲突保护：保存时会带上读到的文件 mtime，如果磁盘上的文件已被另一台改过（相差超过 2ms），服务端返回 `CONFLICT`，界面提示「先载入最新版本」而不是直接覆盖。

## 命令行

```bash
npm start                 # 等同 node web/server.js
npm run web:lan           # 局域网模式
PORT=8000 npm start       # 换端口（默认 7788，被占用会自动 +1 试到 7788~7797）
DAYBOOK_VAULT=/path/to/vault npm start
DAYBOOK_NO_OPEN=1 npm start   # 不自动开浏览器
```

接口一览（都在本地，需登录态）：`/api/status` `/api/setup` `/api/unlock` `/api/lock` `/api/list` `/api/entry` `/api/search` `/api/password` `/api/export`。
同一 IP 连续 5 次密码错误会封 30 秒。

## 测试

```bash
npm test        # 明文仓库 12 项 + 加密仓库 19 项 + 导入 11 项
```

加密那组覆盖：设密码导入旧明文、错误密码、磁盘上无明文残留、写入读出、陈旧 mtime 冲突、改密码后旧密码失效、导出明文、删除进废纸篓、密文被篡改能被 GCM 识别。

导入那组覆盖：年份继承与跨年推断、日期写成二级标题、同日多节合并、不存在日期跳过、误覆盖防护、二次导入全跳过、拼接模式、磁盘上只有密文。

## 桌面版还在（可选）

原来的 Electron 版完整保留在 `desktop/`，用的是 `lib/store.js`（明文仓库，不加密）：

```bash
npm run desktop      # 跑源码
npm run dist:mac     # 打 dmg/zip（约 10 秒覆盖 .app，不用卸载重装）
npm run dist:win     # 需在 Windows 机器上或 GitHub Actions 里跑
```

网页版和桌面版共用 `lib/model.js` 的文本格式，所以两边的文件格式是一致的（一个是 `.md`，一个是 `.md.enc`）。

## 已知边界

- **忘密码 = 数据打不开**。这是加密的必然结果，没有后门
- 服务默认只监听 `127.0.0.1`；用 `--lan` 会监听所有网卡，**只在你信得过的网络里开**（同一 WiFi 下的其他人能访问到登录页，但仍需要密码）
- 会话有效期：解锁后 8 小时无操作自动失效；关闭浏览器标签不会立刻锁定，需要手动点「锁定」
- 导出明文是明文，导完记得处理掉
- 网页版没有「在 Finder 里打开文件夹」按钮（浏览器做不到），需要时直接去 `~/Documents/DiaryVault`

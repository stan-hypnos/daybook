# 日课 · Daybook

**加密优先的本地日记：浏览器当界面，本机一个小服务读写磁盘，每篇日记以 AES-256-GCM 密文落盘。**
**An encrypted, local-first diary. The browser is the UI, a tiny local Node service owns the disk, every entry is ciphertext at rest.**

<p>
  <img alt="Node" src="https://img.shields.io/badge/Node-18%2B-339933?logo=node.js&logoColor=white">
  <img alt="no dependencies" src="https://img.shields.io/badge/runtime%20deps-none-success">
  <img alt="AES-256-GCM" src="https://img.shields.io/badge/AES--256--GCM-envelope%20encryption-informational">
  <img alt="Platform" src="https://img.shields.io/badge/macOS%20%7C%20Windows-supported-success">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-blue">
</p>

## English

Daybook is a Markdown-flavoured diary that encrypts every entry on disk. Double-click a start script, the browser opens `http://127.0.0.1:7788`, you set a passphrase once and unlock on each launch. Entries are stored as `AES-256-GCM` ciphertext inside a plain folder — so Syncthing, Time Machine, or a stolen laptop only ever leak ciphertext. Passphrase = key; there is no recovery path, by design.

- **No cloud, no account, no database.** A single Node process with zero runtime dependencies reads and writes files.
- **Same code on macOS and Windows.** Edit CSS or JS, refresh the browser, done — no rebuild, no packaging.
- **Export when you want plain text.** The export button decrypts into `~/Documents/Daybook-export-<timestamp>/` as ordinary Markdown, images rewritten to `../assets/...`.
- **Optional Electron desktop build** lives in `desktop/`, and a GitHub Actions workflow builds `.dmg` / `.exe` on tag.

Quick start (macOS / Linux / Windows with Git Bash): `./start.command` — Windows: double-click `start.bat`. Storage defaults to `~/Documents/DaybookVault`, override with `DAYBOOK_VAULT`.

## 它长什么样

![首次设置密码](screenshots/web-first-setup.png)

![浅色 · 编辑模式](screenshots/web-light.png)

![深色 · 墨夜纸色](screenshots/web-dark.png)

## 三十秒上手

**想当成一个 App 用**：去 [Releases](../../releases/latest) 下 `Daybook-...-mac-arm64.dmg`（macOS）或 `...-win-x64.exe`（Windows），装完双击就是。桌面版里跑的就是这一套网页界面，功能一模一样，不用装 Node。

**想自己跑源码**：下面这四步。


1. 装 [Node.js](https://nodejs.org)（选 LTS 版本，装一次就够了）
2. **双击 `start.command`**（Windows 双击 `start.bat`）
3. 浏览器会自动打开 `http://127.0.0.1:7788`，第一次让你设密码（至少 6 位）
4. 开始写。服务在后台跑，那个终端窗口会自己关掉，不用管它；想停服务双击 `stop.command`

再双击一次不会开第二个实例：脚本发现服务已经在跑，直接帮你打开页面就结束，窗口一样会自己关掉。

> 密码就是钥匙，**没有找回渠道**。忘了密码，密文就解不开。设密码的时候顺手记进密码管理器。

## 文件都在哪

| 东西 | 位置 |
| --- | --- |
| 应用本体（改这里） | 项目目录 `Daybook/` |
| 一键启动 | `start.command`（macOS）/ `start.bat`（Windows） |
| 一键停止 | `stop.command` |
| 局域网启动 | `start-lan.command` / `start-lan.bat` |
| 你的日记 | `~/Documents/DaybookVault/`（可用 `DAYBOOK_VAULT` 改） |
| 图片附件（加密） | `~/Documents/DaybookVault/.daybook/assets/` |
| 导出/备份 | `~/Documents/Daybook-export-<时间戳>/` |

## 加密是怎么做的

信封加密，两层钥匙：

```
密码 ──scrypt(N=32768,r=8,p=1)──> KEK ──包裹──> 主密钥（32 字节，随机生成，从不上盘明文）
                                                    │
                                          直接加密每一个日记文件
```

- 日记文件：`DaybookVault/2026/2026-03-01.md.enc`，内容是 `{"v":1,"iv":...,"tag":...,"data":...}`
- 密钥文件：`DaybookVault/.daybook/config.json`，只存盐和被 KEK 包裹后的主密钥
- 改密码只重写 config.json，**不碰任何日记文件**，所以瞬间完成
- 密码对不对，靠 GCM 认证判断，不用另存哈希
- 首次设密码时，如果文件夹里已有明文 `.md`，会自动加密并归档原件到 `.daybook/plaintext-archive/<时间戳>/`
- 删除是移到 `.daybook/trash/`，不真删

仓库里除了 `.daybook/` 之外，看不到任何可读内容——这一条有单测盯着（`tools/test-vault.js` 会验磁盘上是否泄漏明文）。

**边界要清楚**：这挡的是「文件被拷走、网盘同步泄漏、电脑丢了」。挡不住「有人在你解锁状态下用你的浏览器」。所以离开电脑前点一下左下角「锁定」。

## 数据在哪

```
~/Documents/DaybookVault/            默认位置，可用 DAYBOOK_VAULT 环境变量改
├── .daybook/
│   ├── config.json                盐 + 包裹后的主密钥
│   ├── trash/                     删除的日记（密文）
│   └── plaintext-archive/         首次加密时归档的旧明文
├── 2025/
│   └── 2025-12-31.md.enc
└── 2026/
    └── 2026-03-01.md.enc
```

想拿明文做备份 / 迁移：界面左下角「导出」，会输出到 `~/Documents/Daybook-export-<时间戳>/`，按年份分目录的普通 `.md`，**图片一并解密到同级的 `assets/`**，正文里的链接自动改写成 `../assets/xxx.png`。整个文件夹拿去 Typora、Obsidian、VSCode 打开，图都在。导出目录**故意不放在仓库里**，免得明文又被同步出去。

## 左栏怎么翻

按「年 → 月」两级折叠：

- 最近一年（当前年份）默认展开，更早的年份默认收起
- 展开的年份里，最上面那个月默认展开，其余月份收起
- 点年或月那一行就能展开／收起，数字是那一组里有几篇
- 你的开合状态记在浏览器里，下次打开还是原样
- 搜索时自动平铺结果，不被折叠挡住
- 点某一天时，它所在的年、月会自动展开，不会出现「点了看不见」



## 写的时候顺手的几样东西

### 编辑区会实时排版

写的是 Markdown，看到的是排好版的样子：

- 打 `# 标题`，回车那一瞬间就变成大标题；`**加粗**` 当场变粗、`- 项` 变成圆点、`> ` 变成引用、三个反引号的代码块直接显示成灰底代码框
- **点到哪一段，那一段才露出源码**（例如 `**加粗**` 的星号），改完回车或点到别处，又变回排版好的样子
- 回车断段；在一段中间按回车，会把后半截带到下一段
- 列表里回车会自动续上 `- ` 或 `2. `；字母序号也认（`a. ` 回车就是 `b. `），缩进层级跟着走
- `Tab` 加一级缩进、`Shift+Tab` 退一级，缩进后的子项照样自己续号；空的列表项再按回车就退出列表
- 段首按退格：这一段并到上一段末尾，光标停在拼接处；如果这段是列表项，`- ` / `2. ` 符号会自动去掉
- `⌘A` 选整篇、`⌘C` 复制出来就是 Markdown 源码（星号、井号都在，不是排过版的纯文本）
- 从句子中间按下鼠标拖一段也能选中（块内、跨块都行），`⌘C` 复制的是这一段对应的 Markdown 源码；选完再点一下段落才进编辑，拖选不会被抢走
- 一天可以写多篇：右上角「新一篇」（或 `⌘N`）接着当天编号，文件是 `2026-12-01-2.md.enc`；列表里同一天会分两条，后写的挂「第2篇」小牌子
- 自己在段间多留的空行会原样存下来（存成两个空行），重开不会自动吞掉；只有点「一键整理」并勾了「连续空行压缩」时才会收
- 点「今天」或「新一篇」时，时间空着就自动填成此刻（`HH:MM`）；已经有时间的篇目不动，免得把当时的记录改成现在

### 贴图片

在正文里直接 **⌘V 粘贴截图**（或把图片文件拖进编辑区），图片当场就出现在光标的位置——不用切预览、不用点任何按钮。图片会被存进 `.daybook/assets/` 并加密，保存时正文里记的是这一条：

```
![图片](/api/asset?name=78a67047943705a7.png){width=300}
```

编辑器里看到的是图片本身，文字部分仍然是 Markdown 原文（`#` 标题、`**加粗**` 照旧），只有图片语法被换成了真实图片。

- 图片按内容哈希命名，同一张图贴两次不会存两份
- 大图会先缩到最长边 1800 再存，避免仓库被十几 MB 的原图撑爆
- 超过 20MB 拒绝；SVG 不支持（同源 SVG 能跑脚本，不开这个口子）

**调尺寸**：鼠标移到编辑区里的图片上，右下角浮出一个小方块，按住左右拖就能改宽度，松手自动写回 `{width=N}` 并保存。下次打开还是这个宽度。

### 纸色

右上角「纸色」有八张底子：宣纸、雾霭、青瓷、暖砂、藕荷、海盐，以及两张深色——墨夜、夜航。点一下就换，记在浏览器里，下次打开还是这张。

纸色会同时调整底、面板、字、辅助线和强调色，不是只换一层背景，深色纸上的字也是配好的亮色。

### 文字排版助手

右上角「排版」，像飞书那个一样，勾选要做的几件事，点「一键整理」：

| 选项 | 做什么 |
| --- | --- |
| 中文与英文、数字之间加空格 | `我用MacBook写` → `我用 MacBook 写` |
| 中文语境标点统一成全角 | `第一,第二.` → `第一，第二。`，中文括号也转全角 |
| 去掉多余空格与行尾空格 | 连续空格压成一个，行尾空白清掉 |
| 全角数字、字母转回半角 | `２０２６` → `2026` |
| 连续空行压缩成一段 | 四五行的空档收成一个空行 |

- **先在正文里选中一段**，就只改选中那段；没选就是全文
- 代码块、行内代码、链接地址会被保护起来，一个字都不动
- 整理完立刻走正常的自动保存，可以 ⌘Z 前先看一眼

### 时间标签

心情、天气后面多了一个「时间」框，写 `16:47` 这种 24 小时制、精确到分。输入 `9` 或 `9:5` 会自动补成 `09:00` / `09:05`，存进 frontmatter 的 `time` 字段，左栏列表里也会显示。

### 整理过往日记（命令行）

网页上不再摆「整理」按钮——那是一次性的活。要用的时候跑这两条：

```bash
DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js scan time   # 看哪些篇能从正文认出时间
DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js apply time  # 真的补进去

DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js scan dup    # 看哪些篇整段重复了两遍
DAYBOOK_PASSWORD=你的密码 node tools/tidy-once.js apply dup   # 真的删掉后一份
```

- 先 `scan`，看清列表再 `apply`，两步分开
- `apply` 前会把整个库的密文备份到 `.daybook/backup-<类型>-<时间戳>/`，不满意整份拷回去
- 认时间认得这些写法：`16:47`、`下午 4 点`、`下午4点半`、`晚上十点半`、`凌晨 1 点 20 分`、`中午 12 点`
- 只有整段（≥40 字）被完整复制才算重复，宁可漏也不误删

## 改界面、加功能

这才是这套结构的意义：

| 想改什么 | 改哪个文件 | 怎么生效 |
| --- | --- | --- |
| 配色、间距、字体 | `web/public/style.css` | 存盘后刷新浏览器 |
| 界面布局、按钮 | `web/public/index.html` | 刷新 |
| 交互逻辑、自动保存、搜索 | `web/public/app.js` | 刷新 |
| Markdown 渲染规则 | `web/public/markdown.js` | 刷新 |
| 读写磁盘 / 接口 / 加密 | `web/server.js`、`lib/vault.js` | 重启服务（双击 `stop.command` 再双击 `start.command`） |
| 文本格式（frontmatter、字数） | `lib/model.js` | 桌面版和网页版共用这一份 |
| 一键排版、时间识别、重复检测 | `lib/tidy.js` | 存盘后刷新（浏览器里也叫 `Tidy`） |
| 纸色方案 | `web/public/app.js` 里的 `PAPERS` | 刷新 |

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
2. Mac 上把 `~/Documents/DaybookVault` 加为共享文件夹，Windows 上接受共享，落到比如 `D:\DaybookVault`
3. Windows 端设环境变量 `DAYBOOK_VAULT=D:\DaybookVault` 再启动 `start.bat`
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
npm test        # 明文仓库 12 项 + 加密仓库 19 项 + 导入 11 项 + 整理 22 项
```

加密那组覆盖：设密码导入旧明文、错误密码、磁盘上无明文残留、写入读出、陈旧 mtime 冲突、改密码后旧密码失效、导出明文、删除进废纸篓、密文被篡改能被 GCM 识别。

导入那组覆盖：年份继承与跨年推断、日期写成二级标题、同日多节合并、不存在日期跳过、误覆盖防护、二次导入全跳过、拼接模式、磁盘上只有密文。

整理那组覆盖：24 小时制与「下午/晚上/凌晨/中午」各种写法的换算、同一段复制两遍的识别与删除、正常日记不误判、太短的句子不当重复、中英文加空格、标点全角化、全角数字转半角、代码块与链接地址不被破坏、连续空行压缩。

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
- 网页版没有「在 Finder 里打开文件夹」按钮（浏览器做不到），需要时直接去 `~/Documents/DaybookVault`
- 图片以密文存在 `.daybook/assets/`；导出时会把它们解密成 `assets/` 下的真文件，但注意这就等于在磁盘上留了明文图片，导完记得处理
- 外链图片（`https://...`）默认不加载（CSP 只放行同源和 data URI），贴了会显示成破图；要长期保存就粘贴本地图片

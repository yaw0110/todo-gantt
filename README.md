# 时段待办（todo-gantt）

[![CI](https://github.com/yaw0110/todo-gantt/actions/workflows/ci.yml/badge.svg)](https://github.com/yaw0110/todo-gantt/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/yaw0110/todo-gantt)](https://github.com/yaw0110/todo-gantt/releases/latest)

按**时间段**安排每天要做的事，用**甘特图**看清一天 / 一周里每个时段在做什么，用**报表**复盘时间花在哪。
零 npm 依赖，数据放在你自己的机器上。两种用法：

- **单机**：Mac 原生 App，数据在本机文件里，本机 agent 通过命令行 / MCP 直接读写。
- **多端**：用 Docker 跑「时段待办服务」，Mac App、Windows、浏览器 / 手机、远程 agent 连同一份数据，实时同步。

| 组件 | 系统要求 |
|---|---|
| Mac App | macOS 13 及以上，Apple 芯片和 Intel 都行 |
| 命令行 / MCP 单文件 | macOS（Apple 芯片）、Linux x64、Windows x64；不需要装 Node |
| 多端同步服务 | Docker（amd64 / arm64），或 Node 22 以上直接运行 |
| 从源码构建 | Node 22 以上；构建 Mac App 还需要 Xcode 命令行工具 |

## 怎么用（先看这里）

先分清两样东西：**Mac App** 是带界面的程序，双击打开；**命令行 `todo-gantt`** 是给终端和 agent 用的（让 Claude Code 等直接读写你的待办），不是给人点的。

| 你想… | 一行命令 | 得到什么 |
|---|---|---|
| **在 Mac 上直接用** | `curl -fsSL https://github.com/yaw0110/todo-gantt/releases/latest/download/install.sh \| sh` | 装好「时段待办」App 并自动打开（以后在启动台 / 应用程序里找），同时装好命令行 |
| **让 agent 读写我的待办**（Mac / Linux） | 同上一行 | 命令行装到 `~/.local/bin/todo-gantt`，脚本会打印接入 Claude Code 的那条命令 |
| **让 agent 读写我的待办**（Windows） | PowerShell 里：`irm https://github.com/yaw0110/todo-gantt/releases/latest/download/install.ps1 \| iex` | 命令行 `todo-gantt.exe`，自动加进 PATH |
| **多台设备 / Windows 要界面** | `docker run …`（见下文「Docker 部署」） | 服务 + 浏览器（Edge / Chrome 里「安装为应用」，有独立窗口） |
| **改代码** | `git clone` 后 `npm run mac:install`（见「从源码安装与运行」） | 从源码构建 |

安装脚本会：下载最新发布 → 用 `SHA256SUMS.txt` 校验（不对就拒绝安装）→ 装好 → 去掉 macOS 的「来自网络」拦截标记，所以**不用**右键打开、也不用敲 `xattr`。不放心 `curl | sh` 的话，先下载下来看一眼再运行：`curl -fsSL …/install.sh -o install.sh && less install.sh && sh install.sh`。选项见 `sh install.sh -h`（`--app-only`、`--cli-only`、`--version v0.6.1`……）。Intel Mac 上脚本只装 App（命令行单文件目前只有 Apple 芯片版；Intel 上要命令行，请从源码用 `node bin/todo-gantt.js`）。

### 手动下载

到 [Releases](https://github.com/yaw0110/todo-gantt/releases/latest) 下载，每个文件都有 `SHA256SUMS.txt` 校验：

| 文件 | 说明 |
|---|---|
| `install.sh`、`install.ps1` | 上面的一键安装脚本 |
| `TodoGantt-*-macos-universal.zip` | Mac App，Apple 芯片和 Intel 通用 |
| `todo-gantt-macos-arm64`、`todo-gantt-linux-x64`、`todo-gantt-windows-x64.exe` | 命令行 + MCP 单文件，**不需要装 Node**；不含 `serve`（多端服务请用 Docker） |
| `ghcr.io/yaw0110/todo-gantt` | Docker 多端同步服务镜像（amd64 / arm64） |

**手动下载的 macOS 注意**：这些程序没有 Apple 开发者证书签名（ad-hoc 签名、未公证），用浏览器下载后会带「来自网络」的隔离标记，系统会拦截（App 弹警告，命令行程序会 `Killed: 9`）。下载后执行一次：

```sh
xattr -cr 时段待办.app                       # Mac App（也可以右键 →「打开」）
xattr -d com.apple.quarantine todo-gantt-macos-arm64 && chmod +x todo-gantt-macos-arm64   # 命令行程序
```

用 `curl -L -o …` 或 `gh release download` 下载的不带隔离标记，不用这一步；Linux 下载后 `chmod +x` 即可。命令行版的数据放在各系统习惯的位置：macOS `~/Library/Application Support/TodoGantt`（与 App 共用同一份）、Windows `%APPDATA%\TodoGantt`、Linux `~/.local/share/TodoGantt`，可用 `TODO_GANTT_DATA_DIR` 改。

这些都由 GitHub Actions 在打 tag（`v*`）时自动构建（`.github/workflows/release.yml`）。

### 更新与卸载

- **更新**：再运行一遍安装命令，会下载最新版覆盖（数据不受影响）；App 没有自动更新。
- **卸载**：删掉 `/Applications/时段待办.app`（或 `~/Applications/时段待办.app`）和 `~/.local/bin/todo-gantt`；Windows 删 `%LOCALAPPDATA%\todo-gantt` 并从用户 PATH 里去掉。数据在下面「数据」一节的位置，卸载**不会**删它，想彻底清掉再手动删。

## 从源码安装与运行

```sh
git clone https://github.com/yaw0110/todo-gantt.git && cd todo-gantt
npm run mac:install      # 编译并装到 ~/Applications/时段待办.app（需要 Xcode 命令行工具，无需 npm install）
open ~/Applications/时段待办.app
npm run cli:install      # 可选：把 CLI 链接到 ~/.local/bin/todo-gantt
```

`npm run mac` 只生成 `dist/时段待办.app` 不安装。默认窗口 1120×720，可拖小到 680×460。

### Docker 部署（多端同步）

**最快**：直接用发布好的镜像（amd64 / arm64），不用克隆源码：

```sh
docker run -d --name todo-gantt --restart unless-stopped -p 8080:8080 \
  -e TODO_GANTT_TOKEN='换成一串足够长的随机字符' -e TZ=Asia/Shanghai \
  -v todo-gantt-data:/data ghcr.io/yaw0110/todo-gantt:latest
```

或者从源码构建（可改配置）：

```sh
cp .env.example .env          # 改 TODO_GANTT_TOKEN（访问口令）；拉不到 Docker Hub 时打开 NODE_IMAGE 那行用国内镜像站
docker compose up -d --build
docker compose logs todo-gantt   # 没设口令时，这里会打印自动生成的口令
```

数据在卷 `todo-gantt-data`（容器内 `/data`）：`data.json`、agent 写入前的快照 `backups/`、自动生成的口令 `server-token`。
镜像基于 node:22-alpine，以非 root 运行，带健康检查；时区默认 Asia/Shanghai（「今天」「已过时」和报表按它算，`TZ` 可改）。
不用 Docker 也行：`todo-gantt serve --port 8080`。

### 各端连接

| 端 | 怎么连 |
|---|---|
| 浏览器 / 手机 | 打开 `http://<服务地址>:8080`，输入口令 |
| Windows / Mac 安装为应用 | Edge / Chrome 打开服务地址 → 地址栏「安装」（PWA，需要 HTTPS 或 localhost）；局域网纯 http 时用「更多工具 → 创建快捷方式 → 在窗口中打开」，同样是独立窗口 |
| Mac App | 菜单「文件 → 连接服务器…」填地址和口令；「文件 → 使用本机数据」切回（本机数据一直保留） |
| 远程 agent | MCP：`http(s)://<服务地址>/mcp`，请求头 `Authorization: Bearer <口令>`；或 REST：`/api/tasks`、`/api/report` |

### HTTPS（想完整「安装为应用」、或要在公网用）

浏览器只在 **HTTPS 或 localhost** 下提供完整的「安装为应用」（独立窗口、开始菜单图标）。服务本身只讲 http，在前面套一层 HTTPS 即可（登录 cookie 会自动带上 `Secure`）。下面两种写法**没有在本机实测**（这台机器没有对应环境），配置很短，遇到问题再调：

- **Tailscale（最省事，适合自己的几台设备）**：服务所在机器装好 Tailscale 并登录，运行 `tailscale serve --bg 8080`，其它设备用它给的 `https://<机器名>.<tailnet>.ts.net` 访问，证书自动管理，不暴露到公网。
- **Caddy（有自己的域名时）**：`Caddyfile` 写
  ```
  todo.example.com {
      reverse_proxy 127.0.0.1:8080
  }
  ```
  Caddy 会自动申请并续期证书；`/api/events`（实时推送）不需要额外配置。

不管哪种，口令都换成足够长的随机串（`openssl rand -base64 24`），并且不要把 8080 端口直接开放到公网。

## 用法

**界面**：顶栏「‹ 日期 › · 今天 · 日 / 周 · ⋯」；左侧栏是一句话输入、完成进度和当天的待办清单；右侧是甘特图。

- **一句话添加**：输入时框内实时显示识别出的 日期 / 时间 / 事项 / 分类，回车保存。
  - 日期：今天、明天、后天、明早、今晚、周三、下周一、11月30号、12/24、2026-12-05
  - 时间：9:00-10:30、9.30-11.00、9点到10点半、下午3-5点、晚上八点到十点、十点一刻、中午12点到1点半、写代码到11点、半小时后、现在
  - 时长：1小时、一个半小时、半小时、45分钟、一刻钟、1.5h、30m
  - 没说上午下午的 1～5 点按下午算（「3点开会」= 15:00）；没写时间就接在那天最后一个任务之后（今天则不早于现在）
  - 分类：`#工作` 指定；不写就按关键词猜（开会 / 周报 → 工作，读书 / 英语 → 学习，健身 / 跑步 → 运动，吃饭 / 买菜 → 生活）
- **完成**：单击清单里的任务（或甘特图左列的任务名）切换 已完成 / 未完成；清单里悬停出现 ✎ 编辑。
- **甘特图**：拖条平移，拖两端改时长（15 分钟吸附），点条编辑；在空白处拖出一段 = 新建这个时段的任务。横轴默认 9:00–22:00，有更早 / 更晚的任务自动扩展；看今天时红线标出现在。
- **框选批量操作**：在甘特图顶部的时间刻度上按住拖动，框出一个时段（周视图里是整周每天的这个时段），与之有交集的任务会被标出；**回车**（或 Delete）删除，Esc 取消，也可点「标为完成」。
- **周视图**：一天一行，同一天重叠的任务自动分泳道；点左侧某天进入那天的日视图。
- **报表**（顶栏「报表」，或按 R / ⌘3）：本周 / 本月 / 近 7 天 / 近 30 天；完成率（与上期对比）、计划与完成时长、过时未完成；中文结论；按分类的时间分布与完成率；App 手动建 vs agent 写入的对比；每日趋势（点某天进入那天）；24 小时时段分布；过时清单。「复制 Markdown」可直接贴给 agent 或写周报。
- **⋯ 菜单**：配色（莫兰迪 / 清新 / 鲜明；工作、学习、运动、生活颜色固定）、主题（跟随系统 / 浅色 / 深色）、显示全天 0–24 点、未完成的顺延到明天、撤销、导入 / 导出 JSON。
- **日期**：点日期标题弹出月历（有任务的日子带点）。
- **撤销**：删除、拖动、顺延、导入、外部写入都能撤销。

**快捷键**

| 键 | 作用 |
|---|---|
| ⌘N / N | 聚焦一句话输入框 |
| ⌘1 / ⌘2 / ⌘3，D / W / R | 日视图 / 周视图 / 报表 |
| ⌘T / T | 回到今天 |
| ⌘[ ⌘]，← → | 上一天 / 下一天（周视图里按周） |
| ⌘Z | 撤销（在输入框里撤销文字，其它时候撤销任务改动）；⇧⌘Z 重做文字 |
| 回车 / Delete，Esc | 框选之后删除 / 取消；Esc 也会依次收起月历、⋯ 菜单 |
| ⌘= ⌘- ⌘0 | 放大 / 缩小 / 实际大小（会记住） |
| ⌘O / ⌘E | 导入 / 导出 |
| ⌘R，⌃⌘F | 重新载入页面，全屏 |

菜单「文件 → 在访达中显示数据文件」可以找到数据文件。

## 给 agent 用：CLI 与 MCP

CLI 和 MCP 直接读写 App 的数据文件（锁文件 + 原子写，文件损坏时拒绝写入）。App 开着时会自动刷新，提示「外部写入：新增 / 修改 / 删除」，可一键撤销，新写入的任务会闪一下。

### CLI

```sh
todo-gantt add "明天上午10点 和产品开会 1小时 #工作"                     # 一句话新建
todo-gantt add --title 写周报 --date 周三 --start 9:00 --end 10:30 [--duration 分钟] [--category 工作] [--note …]
todo-gantt list [today | 明天 | 2026-12-01 | week] [--from D --to D] [--undone]   # 别名 ls
todo-gantt done <id|标题>          todo-gantt undone <id|标题>
todo-gantt update <id|标题> [--title …] [--date …] [--start HH:MM] [--end HH:MM] [--duration 分钟] [--category …] [--note …]   # 别名 edit；只改 --start 时整体平移
todo-gantt rm <id|标题>                                                    # 别名 delete
todo-gantt rm --date 今天 --start 9:00 --end 12:00 [--week] [--dry-run]    # 按时间段批量删（与时段有交集的都删）
todo-gantt rm --date 明天 --whole-day [--dry-run]                          # 删整天
todo-gantt rm --ids a1b2,c3d4,写周报 [--dry-run]                           # 按 id 批量删
todo-gantt postpone [日期]          todo-gantt parse "一句话"              # 顺延未完成 / 只预览解析
todo-gantt report [week|month|last7|last30] [--date D] [--from D --to D] [--json]   # 分析报表（默认 Markdown）
todo-gantt backups                  todo-gantt restore <快照名>             # 自动快照列表 / 从快照恢复
todo-gantt serve [--port 8080] [--host 0.0.0.0]                            # 启动多端同步服务（Docker 里就是它）
todo-gantt path                     todo-gantt mcp                         # 数据文件位置 / 以 MCP 服务运行
todo-gantt --help                   todo-gantt --version
```

日期可写 YYYY-MM-DD / today / tomorrow / 今天 / 明天 / 周三 / 下周一 / 12月1号；id 可只写前 4 位以上，也可以用唯一的完整标题。所有命令加 `--json` 输出 JSON。环境变量 `TODO_GANTT_DATA_DIR` 可换数据目录。

### MCP

本机（stdio）：装好命令行后用 `todo-gantt mcp`（单文件版不需要 Node；从源码运行则是 `node bin/todo-gantt.js mcp`）；服务（HTTP）：`POST /mcp`，带 `Authorization: Bearer <口令>`。工具相同：

| 工具 | 参数 | 作用 |
|---|---|---|
| `add_task` | `text`，或 `title` + `date` `start` `end` / `duration_minutes` `category` `note` | 新建一个任务 |
| `add_tasks` | `tasks: [...]`（每项同上，最多 100 条） | 批量新建，全部校验通过才写入 |
| `list_tasks` | `date` `week` `from` `to` `include_done` | 查某天 / 整周 / 日期区间 |
| `update_task` | `id`（或前缀 / 唯一标题）、`where_date`，及要改的字段、`done` | 修改；只给 `start` 时整体平移 |
| `complete_task` | `id`、`done`（默认 true） | 标记完成 / 取消完成 |
| `delete_task` | `id` | 删除一个 |
| `delete_tasks` | `ids`，或 `date` `week` + `start` `end` / `whole_day`；`dry_run` | 批量删除（删整天必须明确 `whole_day=true`） |
| `postpone_unfinished` | `date` | 某天未完成的顺延到第二天 |
| `get_report` | `period`（week / month / last7 / last30）、`date`，或 `from` `to` | 分析报表：中文结论 + Markdown + 结构化数据 |
| `parse_task` | `text` `date` | 只预览一句话的解析结果 |

接入：

```sh
# 本机：用一键安装脚本装好的命令行（~/.local/bin/todo-gantt）
claude mcp add --scope user todo-gantt -- ~/.local/bin/todo-gantt mcp   # Claude Code
codex mcp add todo-gantt -- ~/.local/bin/todo-gantt mcp                 # Codex

# 远程：连 Docker 里的服务（把地址和口令换成你的）
claude mcp add --transport http --scope user todo-gantt http://<服务地址>:8080/mcp \
  --header "Authorization: Bearer <口令>"
```

pi 不走 MCP，装好命令行后直接让它调用 `todo-gantt`。说明：服务端的 `/mcp` 接口我用 JSON-RPC 请求测过；上面接入 Claude Code / Codex 的命令参数来自它们的 `mcp add --help`，没有逐个实际连过。

### agent 支路的安全设计

CLI / MCP 是 agent 单独启动的进程，和 App 只在 `data.json` 这一个文件上交汇；它们崩溃、没装都不影响 App。交汇点上的保护：

- **同一把锁**：App 和 CLI / MCP 写文件都要先拿 `data.json.lock`，写入是「临时文件 + 改名」，不会读到半个文件。
- **不覆盖没合并的改动**：App 写之前先比对文件是否被外部改过；改过就不写，先把 App 里的改动和文件里的改动做三方合并（只改一边取那边；两边都改同一个任务以 App 为准；一边删一边改则保留改过的），再写回。外部改动推进 App 时也同样合并。
- **坏文件不覆盖**：App 读不出存档时进入只读保护（横幅提示，不写回）；CLI / MCP 遇到坏文件直接拒绝。
- **写前快照**：CLI / MCP 每次写入前把旧文件存进 `backups/`（保留 30 份），`todo-gantt backups` 查看、`todo-gantt restore <名字>` 恢复。App 开着时 agent 的每次写入还能在 App 里撤销。
- **能力收窄**：MCP 只有任务增删改查，不接受路径参数、不执行命令、不联网；批量新建一次最多 100 条，删整天必须显式 `whole_day=true`，可先 `dry_run`。agent 写入的文字在 App 里只当文本显示。

### 服务接口（REST）

| 接口 | 作用 |
|---|---|
| `GET /healthz` | 健康检查（不要口令） |
| `GET /api/state`，`PUT /api/state` | 整份读写；PUT 带 `baseRev`，被别人改过返回 409 + 最新内容（页面据此三方合并） |
| `GET /api/events` | SSE，数据一变就推新版本号 |
| `GET /api/tasks?date=&from=&to=&week=&undone=`，`POST /api/tasks` | 查 / 建任务（POST 体同 MCP `add_task`，记为来源 api） |
| `GET /api/report?period=&date=&from=&to=&format=md` | 报表（默认 JSON） |

除 `/healthz`、登录页和安装应用用的清单 / 图标外，都要口令（`Authorization: Bearer`，或登录后的 cookie）。

## 数据

数据是一个 `data.json`，放在各系统习惯的位置（`TODO_GANTT_DATA_DIR` 可改）：

| 系统 | 位置 |
|---|---|
| macOS | `~/Library/Application Support/TodoGantt/`（Mac App 与命令行共用同一份） |
| Windows（命令行） | `%APPDATA%\TodoGantt\` |
| Linux（命令行） | `$XDG_DATA_HOME/TodoGantt/`，默认 `~/.local/share/TodoGantt/` |
| Docker 服务 | 容器内 `/data/`（卷 `todo-gantt-data`） |

同目录还有：Mac App 每次启动前备份的 `data.backup.json`、CLI / MCP 写入前的快照 `backups/`。浏览器直接打开页面调试时存在 `localStorage` 的 `todo-gantt:v1`。格式：

```json
{ "version": 1,
  "tasks": [{ "id": "…", "title": "写周报", "date": "2026-11-29", "start": 540, "end": 630,
              "category": "工作", "note": "", "done": false, "createdAt": 1795000000000 }],
  "settings": { "view": "day", "theme": "system", "fullDay": false, "palette": "morandi" } }
```

`start` / `end` 是当天第几分钟（540 = 09:00），导入时也接受 `"09:00"` 这样的字符串；导入按 id 合并。任务还可以带 `"source"`：`app`（界面里建的）/ `cli` / `mcp` / `api`，后三者在报表里算 agent 写入。

## 架构

### 分层

只允许**向下依赖**；`test/architecture.test.js` 会自动检查，违规直接失败。

```
入口      bin/todo-gantt.js（CLI / MCP / serve）      mac/main.swift（Mac 原生壳）      Dockerfile
            │                                            │ 载入页面、监视数据文件
            ▼                                            ▼
适配层   src/node/  ─ 文件、MCP、服务      src/web/  ─ 页面（浏览器 / WKWebView / PWA）
            │  只依赖 domain                    │  只依赖 domain
            └───────────────┬────────────────────┘
                            ▼
领域层   src/domain/  ─ 纯逻辑，浏览器和 Node 共用，不碰 DOM / 文件 / 网络
```

**domain（领域层）**：依赖方向 `time → dates → task → state`，`nlp`、`format`、`report` 只依赖它们，`ops` 在最上面。

| 模块 | 职责 |
|---|---|
| `time.js` | 「当天第几分钟」的解析 / 格式化、15 分钟吸附、甘特条拖动时的区间计算 |
| `dates.js` | `YYYY-MM-DD` 日期的加减、周起点、中文标签 |
| `task.js` | 任务规整、状态（进行中 / 已过时…）、泳道、冲突、统计、横轴窗口、顺延、分类配色、共享常量 |
| `state.js` | 设置、存档文本读写、导入合并、三方合并 |
| `nlp.js` | 中文一句话解析（规则，不是大模型） |
| `format.js` | 把任务格式化成给人 / agent 读的文字与 JSON |
| `report.js` | 分析报表（App、CLI、MCP、服务共用） |
| `ops.js` | 任务增删改查、批量删除、顺延、按参数出报表（页面的一句话添加、CLI、MCP、服务共用） |

**web（页面层）**：`app.js` 是唯一的装配点——建 store 和共享的 `app` 对象，把各界面模块接上；界面模块互不引用，只通过 `app`（`store`、`selected`、`toast`、`goTo`、`showDay`、`render`、`openEditor`、`toggleDone`、`undo`）协作。

| 模块 | 职责 |
|---|---|
| `app.js` | 入口：装配、渲染节奏、给原生层的 `window.todoApp` |
| `platform.js` / `remote.js` | 数据存在哪：服务模式（`remote.js`，版本号比对 + SSE）/ Mac 本机（原生桥）/ 浏览器（localStorage） |
| `store.js` | 状态、撤销栈、持久化（存储可注入） |
| `gantt.js` · `calendar.js` · `dom.js` | 甘特图渲染 · 自绘月历 · `h()` 构造 DOM（文本只走 textContent） |
| `ui/` | `topbar` `sidebar` `quickadd` `editor` `chart` `selection` `keys` `external` `report` `toast`，一个模块一块界面 |

**node（适配层）**：`datafile.js` 读写 data.json（锁 + 原子写 + 写前快照 + 坏文件拒写 + 版本号比对）；`mcp.js` MCP 消息处理，stdio 与 HTTP 共用；`server.js` 多端同步服务。服务只对外提供 `src/web` 和 `src/domain`，`src/node` 永远不对外，Mac App 包里也不带。

### 数据流

```
Mac App（本机模式）  页面 ⇄ 原生桥 ⇄ data.json ⇄ CLI / stdio MCP        （同一把锁；外部改动由 App 监视并三方合并）
Mac App / 浏览器 / PWA（服务模式）  页面 ⇄ HTTP + SSE ⇄ server.js ⇄ data.json ⇄ 远程 agent（/mcp、/api）
```

### 其它目录

| 目录 / 文件 | 作用 |
|---|---|
| `mac/` | `main.swift` 原生壳（窗口、菜单、缩放、文件面板、连接服务器）、`Info.plist`（版本构建时从 package.json 写入）、`make-icon.swift` |
| `scripts/` | `build-mac.sh`（编译 Swift、同步页面、做图标、签名；`--universal` 出通用包，`--zip` 打包）、`build-cli.mjs`（命令行打成单文件）、`serve.js`（浏览器调试 / e2e 用的本地静态服务） |
| `install.sh`、`install.ps1` | 一键安装脚本（随 Release 发布） |
| `.github/workflows/` | `ci.yml`（每次推送 / PR）、`release.yml`（打 tag 发布） |
| `Dockerfile`、`docker-compose.yml`、`.env.example` | Docker 部署 |
| `manifest.webmanifest`、`sw.js`、`icons/` | 安装为应用（PWA） |
| `test/*.test.js` | 单元测试：domain、store、nlp、ops、report、cli-mcp（含并发写、MCP 握手）、server、**architecture（分层规则）** |
| `test/e2e/` | 浏览器端到端测试：界面主流程、月历、服务模式 |

### 已知遗留

- `src/web/styles.css`（约 900 行）还是一个文件：各块样式交错追加，拆分后要靠逐屏对比才能确认没改坏，暂未拆。
- 数据目录路径在 `src/node/datafile.js` 和 `mac/main.swift` 里各有一份，存储键 `todo-gantt:v1` 在 `src/web/store.js`，改一处要同步另一处（AGENTS.md 有提醒）。

## 开发与测试

```sh
npm test                 # 单元测试（node --test，无依赖）
PLAYWRIGHT_CORE=<playwright-core 目录> npm run e2e   # 浏览器端到端测试（用本机 Chrome；找不到 playwright-core 会跳过）
npm start                # 浏览器调试：http://127.0.0.1:5178/（加 ?demo 填示例）
npm run mac              # 构建 Mac App（只编译本机架构）
npm run mac:release      # 通用二进制（Apple 芯片 + Intel）并打成 zip，发布用
npm run cli:build        # 命令行打成当前平台的单文件，产物在 dist/cli/（首次会把 esbuild / postject 装到 dist/.tools）
```

App 自检截图（用临时数据目录，不碰真实数据）：

```sh
TODO_GANTT_DATA_DIR=/tmp/tg TODO_GANTT_QUERY='?demo' TODO_GANTT_SNAPSHOT=/tmp/tg.png \
  [TODO_GANTT_EVAL='todoApp.setView("week")'] [TODO_GANTT_SNAPSHOT_DELAY=秒] \
  dist/时段待办.app/Contents/MacOS/TodoGantt      # 截完自动退出
```

### 发布

改 `package.json` 的版本 → 提交推送 → 打同名标签并推送：

```sh
git tag -a v0.6.2 -m "说明" && git push origin v0.6.2
```

GitHub Actions 自动：跑测试 → 构建 Mac App 通用包和三平台命令行单文件 → 推送 Docker 多架构镜像到 ghcr.io → 创建 Release（附校验和和安装脚本）。标签必须和 `package.json` 的版本一致，否则失败。在 Actions 页手动运行 Release 默认只演练（不推镜像、不建 Release）。

`ci.yml` 每次推送 / PR 跑单元测试、三平台命令行打包冒烟、Mac App 构建、Docker 构建和启动冒烟。GitHub 的 macOS 构建机偶尔排队很久甚至任务被取消（报 `not acquired by Runner`），重跑失败的任务即可：`gh run rerun <run-id> --failed`。

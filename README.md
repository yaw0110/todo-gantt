# 时段待办（todo-gantt）

按**时间段**安排每天要做的事，用**甘特图**看清一天 / 一周里每个时段在做什么。
Mac 原生 App（Swift 外壳 + 包内页面），零 npm 依赖；数据存在本机文件里，agent 可以通过 CLI / MCP 直接读写。

## 安装与运行

```sh
cd ~/github/todo-gantt
npm run mac:install      # 编译并装到 ~/Applications/时段待办.app（需要 Xcode 命令行工具，无需 npm install）
open ~/Applications/时段待办.app
npm run cli:install      # 可选：把 CLI 链接到 ~/.local/bin/todo-gantt
```

`npm run mac` 只生成 `dist/时段待办.app` 不安装。默认窗口 1120×720，可拖小到 680×460。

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
- **⋯ 菜单**：配色（莫兰迪 / 清新 / 鲜明；工作、学习、运动、生活颜色固定）、主题（跟随系统 / 浅色 / 深色）、显示全天 0–24 点、未完成的顺延到明天、撤销、导入 / 导出 JSON。
- **日期**：点日期标题弹出月历（有任务的日子带点）。
- **撤销**：删除、拖动、顺延、导入、外部写入都能撤销。

**快捷键**

| 键 | 作用 |
|---|---|
| ⌘N / N | 聚焦一句话输入框 |
| ⌘1 / ⌘2，D / W | 日视图 / 周视图 |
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
todo-gantt backups                  todo-gantt restore <快照名>             # 自动快照列表 / 从快照恢复
todo-gantt path                     todo-gantt mcp                         # 数据文件位置 / 以 MCP 服务运行
todo-gantt --help                   todo-gantt --version
```

日期可写 YYYY-MM-DD / today / tomorrow / 今天 / 明天 / 周三 / 下周一 / 12月1号；id 可只写前 4 位以上，也可以用唯一的完整标题。所有命令加 `--json` 输出 JSON。环境变量 `TODO_GANTT_DATA_DIR` 可换数据目录。

### MCP（stdio）

启动命令：`node ~/github/todo-gantt/bin/todo-gantt.js mcp`。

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
| `parse_task` | `text` `date` | 只预览一句话的解析结果 |

接入：

```sh
claude mcp add --scope user todo-gantt -- node ~/github/todo-gantt/bin/todo-gantt.js mcp   # Claude Code
codex mcp add todo-gantt -- node ~/github/todo-gantt/bin/todo-gantt.js mcp                 # Codex
```

pi 不走 MCP，装好 CLI 后直接让它调用 `todo-gantt`。

### agent 支路的安全设计

CLI / MCP 是 agent 单独启动的进程，和 App 只在 `data.json` 这一个文件上交汇；它们崩溃、没装都不影响 App。交汇点上的保护：

- **同一把锁**：App 和 CLI / MCP 写文件都要先拿 `data.json.lock`，写入是「临时文件 + 改名」，不会读到半个文件。
- **不覆盖没合并的改动**：App 写之前先比对文件是否被外部改过；改过就不写，先把 App 里的改动和文件里的改动做三方合并（只改一边取那边；两边都改同一个任务以 App 为准；一边删一边改则保留改过的），再写回。外部改动推进 App 时也同样合并。
- **坏文件不覆盖**：App 读不出存档时进入只读保护（横幅提示，不写回）；CLI / MCP 遇到坏文件直接拒绝。
- **写前快照**：CLI / MCP 每次写入前把旧文件存进 `backups/`（保留 30 份），`todo-gantt backups` 查看、`todo-gantt restore <名字>` 恢复。App 开着时 agent 的每次写入还能在 App 里撤销。
- **能力收窄**：MCP 只有任务增删改查，不接受路径参数、不执行命令、不联网；批量新建一次最多 100 条，删整天必须显式 `whole_day=true`，可先 `dry_run`。agent 写入的文字在 App 里只当文本显示。

## 数据

App 的数据在 `~/Library/Application Support/TodoGantt/data.json`（每次启动先备份成 `data.backup.json`，CLI / MCP 写入前的快照在同目录 `backups/`）；浏览器调试时存在 `localStorage` 的 `todo-gantt:v1`。格式：

```json
{ "version": 1,
  "tasks": [{ "id": "…", "title": "写周报", "date": "2026-11-29", "start": 540, "end": 630,
              "category": "工作", "note": "", "done": false, "createdAt": 1795000000000 }],
  "settings": { "view": "day", "theme": "system", "fullDay": false, "palette": "morandi" } }
```

`start` / `end` 是当天第几分钟（540 = 09:00），导入时也接受 `"09:00"` 这样的字符串；导入按 id 合并。

## 架构

```
mac/main.swift ──────────── 原生外壳：窗口、中文菜单、缩放、文件面板
   │  todogantt://app/  读包内页面          ▲ 监视数据目录，外部改动 → todoApp.externalUpdate()
   │  messageHandlers.store  写 data.json ──┘
   ▼
index.html + src/app.js ─── 页面入口：建 store 和共享的 app 对象，装配 src/ui/*
   ├─ src/ui/         topbar · sidebar · quickadd · editor · chart · selection · keys · external · toast
   ├─ src/gantt.js    甘特图 DOM 渲染          src/calendar.js  自绘月历
   ├─ src/store.js    状态 + 撤销栈 + 持久化    src/platform.js  App / 浏览器 差异（存储、导出、原生桥）
   └─ src/dom.js      h() 构造 DOM（文本只走 textContent）
        │
        ▼  纯逻辑（浏览器、Node 共用，不碰 DOM / 文件）
   src/core.js  时间日期、吸附、状态、泳道、冲突、存档格式、共享常量
   src/nlp.js   中文一句话解析
   src/ops.js   任务增删改查（页面的一句话添加、CLI、MCP 共用）
        ▲
bin/todo-gantt.js ─ CLI ─┬─ src/datafile.js  读写 data.json（锁 + 原子写）
                         └─ src/mcp.js       MCP 服务（stdio JSON-RPC）
```

| 目录 / 文件 | 作用 |
|---|---|
| `mac/` | `main.swift` 外壳、`Info.plist`（版本号构建时从 package.json 写入）、`make-icon.swift` 画图标 |
| `scripts/build-mac.sh` | 编译 Swift、同步页面（rsync --delete）、做图标、ad-hoc 签名；`--install` 同步到 ~/Applications |
| `scripts/serve.js` | 零依赖本地静态服务（浏览器调试 / e2e 用），只监听 127.0.0.1 |
| `test/*.test.js` | 单元测试：core / nlp / store / ops / cli-mcp（含并发写、MCP 握手） |
| `test/e2e/` | 浏览器端到端测试：界面主流程、月历 |

## 开发与测试

```sh
npm test                 # 单元测试（node --test，无依赖）
PLAYWRIGHT_CORE=<playwright-core 目录> npm run e2e   # 浏览器端到端测试（用本机 Chrome；找不到 playwright-core 会跳过）
npm start                # 浏览器调试：http://127.0.0.1:5178/（加 ?demo 填示例）
npm run mac              # 构建 App
```

App 自检截图（用临时数据目录，不碰真实数据）：

```sh
TODO_GANTT_DATA_DIR=/tmp/tg TODO_GANTT_QUERY='?demo' TODO_GANTT_SNAPSHOT=/tmp/tg.png \
  [TODO_GANTT_EVAL='todoApp.setView("week")'] [TODO_GANTT_SNAPSHOT_DELAY=秒] \
  dist/时段待办.app/Contents/MacOS/TodoGantt      # 截完自动退出
```

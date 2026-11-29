# 时段待办（todo-gantt）

按**时间段**安排每天要做的事，用**甘特图**看清一天 / 一周里每个时段在做什么。Mac 原生 App（Swift 外壳 + 包内页面），零 npm 依赖，数据存在本机文件里。

## 安装与运行（Mac App）

```sh
cd ~/github/todo-gantt
npm run mac:install      # 编译并装到 ~/Applications/时段待办.app（需要 Xcode 命令行工具，无需 npm install）
open ~/Applications/时段待办.app
```

`npm run mac` 只生成 `dist/时段待办.app` 不安装。App 是 Swift 写的原生窗口（WKWebView 加载包内页面），不起服务、不开浏览器；
数据保存在 `~/Library/Application Support/TodoGantt/data.json`，每次启动会把上一份留成 `data.backup.json`（菜单「文件 → 在访达中显示数据文件」）。

菜单快捷键：⌘N 新建（聚焦输入框）、⌘1 / ⌘2 日 / 周视图、⌘T 今天、⌘[ / ⌘] 前后翻页、⌘O 导入、⌘E 导出、⌘Z 撤销；⌘= / ⌘- / ⌘0 放大、缩小、实际大小（会记住）。默认窗口 1120×720，可随意拖小（最小 680×460）。

开发时也可以用浏览器调试：`npm start` 打开 http://127.0.0.1:5178/（`/?demo` 填示例）；`npm test` 跑单元测试。

## 给 agent 用：CLI 与 MCP

CLI 和 MCP 直接读写 App 的数据文件（加锁 + 原子写）。App 开着时会自动刷新，提示「外部写入：新增 / 修改 / 删除」，可一键撤销，新写入的任务会闪一下。

### CLI

```sh
npm run cli:install                 # 链接到 ~/.local/bin/todo-gantt
todo-gantt add "明天上午10点 和产品开会 1小时 #工作"
todo-gantt add --title 写周报 --date 周三 --start 9:00 --end 10:30 --category 工作
todo-gantt list [today | 明天 | 2026-12-01 | week] [--undone] [--json]
todo-gantt done <id|标题>   |  undone  |  rm <id|标题>
todo-gantt rm --date 今天 --start 9:00 --end 12:00 [--week] [--dry-run]   # 按时间段批量删
todo-gantt rm --ids a1b2,c3d4 [--dry-run]                                # 按 id 批量删
todo-gantt update <id|标题> --start 14:00 [--end … | --duration 分钟] [--date …] [--title …] [--note …]
todo-gantt postpone [日期]   |  parse "一句话"   |  path   |  help
```

id 可只写前 4 位以上，也可以直接用唯一的完整标题。所有命令加 `--json` 输出 JSON。

### MCP（stdio）

启动命令：`node ~/github/todo-gantt/bin/todo-gantt.js mcp`。工具：

| 工具 | 作用 |
|---|---|
| `add_task` | 新建一个任务：结构化字段（title / date / start / end / duration_minutes / category / note），或 `text` 一句话 |
| `add_tasks` | 批量新建（排一整天），全部校验通过才写入 |
| `list_tasks` | 查某天 / 整周 / 日期区间 |
| `update_task` | 改标题、日期、时间（只给 start 时整体平移）、分类、备注、完成状态 |
| `complete_task` / `delete_task` | 标记完成 / 删除 |
| `delete_tasks` | 批量删除：按 ids，或按日期（+整周）与时间段；删整天要 `whole_day=true`；支持 `dry_run` 预览 |
| `postpone_unfinished` | 某天未完成的顺延到第二天 |
| `parse_task` | 只预览一句话的解析结果 |

接入：

```sh
claude mcp add --scope user todo-gantt -- node ~/github/todo-gantt/bin/todo-gantt.js mcp   # Claude Code
codex mcp add todo-gantt -- node ~/github/todo-gantt/bin/todo-gantt.js mcp                 # Codex
```

pi 不走 MCP，装好 CLI 后直接让它调用 `todo-gantt`（`todo-gantt help` 有完整用法）。

## 功能

- **日视图**：经典甘特图布局——左列就是当天的待办清单（单击切换已完成 / 未完成，悬停出现 ✎ 编辑；时间下方标出 进行中 / 已过时 / 重叠），右侧时间轴逐行对齐，红线标出现在；表头显示完成数、总时长和进度。
- **周视图**：一天一行，同一天时间重叠的任务自动分泳道；点左侧某天进入那天的日视图。
- **拖拽**：拖条平移，拖两端改时长（15 分钟吸附）；点条编辑，点甘特图左侧任务名切换完成；在空白处拖出一段就新建这个时段的任务。
- **一句话添加**，边输边在下方预览识别结果（日期 / 时间 / 事项 / 分类）：
  - 日期：今天、明天、后天、明早、今晚、周三、下周一、11月30号、12/24、2026-12-05
  - 时间：9:00-10:30、9.30-11.00、9点到10点半、下午3-5点、晚上八点到十点、十点一刻、中午12点到1点半、写代码到11点、半小时后、现在
  - 时长：1小时、一个半小时、半小时、45分钟、一刻钟、1.5h、30m
  - 没说上午下午的 1～5 点按下午算（「3点开会」= 15:00）；没写时间就接在那天最后一个任务之后
  - 分类：`#工作` 指定，不写就按关键词猜（开会 / 周报 → 工作，读书 / 英语 → 学习，健身 / 跑步 → 运动，吃饭 / 买菜 → 生活）
- **框选批量操作**：在甘特图顶部时间轴上按住拖动框出一个时段（周视图里是整周每天的这个时段），与之有交集的任务会被红框标出，底部出现「标为完成 / 删除 / 取消」；也可以按 Delete 删除、Esc 取消，删除后能撤销。
- **顺延**：一键把当天没完成的任务挪到明天。
- **配色**：右上角「⋯」菜单里可选 莫兰迪（默认，柔和）/ 清新（浅底 + 色边）/ 鲜明；工作、学习、运动、生活四个分类颜色固定，其它分类自动分配；图表下方有图例。
- **界面**：顶栏只留「‹ 日期 ›、今天、日 / 周、⋯」；配色、主题、全天显示、顺延、撤销、导入导出都收在「⋯」里；点日期标题可直接选日期。
- **撤销**：删除、拖动、顺延、导入都能撤销（按钮或 ⌘/Ctrl+Z）。
- **导出 / 导入**：JSON 文件；导入按 id 合并。
- 浅色 / 深色 / 跟随系统；手机宽度可用。

快捷键：`N` 聚焦输入框，`←` `→` 前后翻页，`T` 回到今天，`D` / `W` 切换日 / 周视图。

## 数据

Mac App 里存在 `~/Library/Application Support/TodoGantt/data.json`；浏览器调试时存在 `localStorage` 的 `todo-gantt:v1`。格式：

```json
{ "version": 1, "tasks": [{ "id": "…", "title": "写周报", "date": "2026-11-29", "start": 540, "end": 630,
  "category": "工作", "note": "", "done": false, "createdAt": 1795000000000 }], "settings": { "view": "day", "theme": "system", "fullDay": false } }
```

`start` / `end` 是当天第几分钟（540 = 09:00），导入时也接受 `"09:00"` 这样的字符串。

## 结构

| 文件 | 作用 |
|---|---|
| `src/core.js` | 纯逻辑：时间与日期换算、拖拽吸附、状态、泳道、冲突、存档解析。不碰 DOM |
| `src/nlp.js` | 一句话任务解析（中文日期 / 时间 / 时长 / 分类） |
| `src/store.js` | 状态、localStorage 持久化、撤销栈（storage 可注入） |
| `src/gantt.js` | 日 / 周甘特图的 DOM 渲染 |
| `src/app.js` | 页面装配：清单、弹窗、拖拽、快捷键、导入导出 |
| `src/dom.js` | 极简 `h()` 构造 DOM，用户文本只走 textContent |
| `test/` | `core` 与 `store` 的单元测试 |
| `scripts/serve.js` | 零依赖本地静态服务（浏览器调试用），只监听 127.0.0.1 |
| `src/ops.js` | 任务增删改查（CLI 与 MCP 共用，纯函数） |
| `src/datafile.js` | 读写数据文件：锁文件 + 临时文件 rename，文件损坏时拒绝写入 |
| `src/mcp.js` | MCP 服务（stdio JSON-RPC，零依赖） |
| `bin/todo-gantt.js` | CLI 入口，`mcp` 子命令启动 MCP 服务 |
| `mac/main.swift` | macOS 外壳：窗口、菜单、自定义 scheme 读包内页面、数据文件读写与外部改动监视、导入导出面板 |
| `mac/make-icon.swift` | 生成 App 图标 |
| `scripts/build-mac.sh` | 编译 Swift、拷页面、做图标、ad-hoc 签名，`--install` 装到 ~/Applications |

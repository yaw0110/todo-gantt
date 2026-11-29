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

菜单快捷键：⌘N 新建（聚焦输入框）、⌘1 / ⌘2 日 / 周视图、⌘T 今天、⌘[ / ⌘] 前后翻页、⌘O 导入、⌘E 导出、⌘Z 撤销。

开发时也可以用浏览器调试：`npm start` 打开 http://127.0.0.1:5178/（`/?demo` 填示例）；`npm test` 跑单元测试。

## 功能

- **日视图**：左边是当天的待办清单（勾选完成、状态：未开始 / 进行中 / 已完成 / 已过时、时间重叠提示、完成率和计划时长），右边是甘特图：每个任务一行，红线标出现在的时间。
- **周视图**：一天一行，同一天时间重叠的任务自动分泳道；点左侧日期切换到那一天。
- **拖拽**：拖条平移，拖两端改时长（15 分钟吸附）；点条编辑；在空白处拖出一段就新建这个时段的任务。
- **一句话添加**，边输边在下方预览识别结果（日期 / 时间 / 事项 / 分类）：
  - 日期：今天、明天、后天、明早、今晚、周三、下周一、11月30号、12/24、2026-12-05
  - 时间：9:00-10:30、9.30-11.00、9点到10点半、下午3-5点、晚上八点到十点、十点一刻、中午12点到1点半、写代码到11点、半小时后、现在
  - 时长：1小时、一个半小时、半小时、45分钟、一刻钟、1.5h、30m
  - 没说上午下午的 1～5 点按下午算（「3点开会」= 15:00）；没写时间就接在那天最后一个任务之后
  - 分类：`#工作` 指定，不写就按关键词猜（开会 / 周报 → 工作，读书 / 英语 → 学习，健身 / 跑步 → 运动，吃饭 / 买菜 → 生活）
- **顺延**：一键把当天没完成的任务挪到明天。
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
| `mac/main.swift` | macOS 外壳：窗口、菜单、自定义 scheme 读包内页面、数据文件读写、导入导出面板 |
| `mac/make-icon.swift` | 生成 App 图标 |
| `scripts/build-mac.sh` | 编译 Swift、拷页面、做图标、ad-hoc 签名，`--install` 装到 ~/Applications |

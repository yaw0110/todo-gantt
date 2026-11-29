# todo-gantt — agent 须知

## 要往用户的待办里写东西时
用 `todo-gantt` CLI（`todo-gantt --help`）或 MCP 工具，不要直接手改 data.json。

## 改代码的规矩
- 交付形态是 Mac App（`mac/main.swift` + 包内页面）。用户不要网页版；`npm start` 只作调试。
- 零依赖、无构建：不引入 npm 依赖或打包工具，除非用户明确要求。e2e 需要的 playwright-core 由环境变量指向，不写进 package.json。
- 分层（README「架构」有图）：
  - 纯逻辑放 `src/core.js` / `src/nlp.js` / `src/ops.js`，不碰 DOM、不碰文件，并在 `test/` 补测试。
  - 页面交互放 `src/ui/*`，每个模块是 `setupXxx(app)` 或 `renderXxx(app, …)`，只通过 `app`（store、当前日期 selected、toast / goTo / render / openEditor / toggleDone / undo）协作，模块之间不互相 import。
  - 宿主差异（原生桥、存储、导出）只在 `src/platform.js`。Node 专用的只有 `src/datafile.js`、`src/mcp.js`、`bin/`。
  - 新的 CLI / MCP 能力先写进 `src/ops.js`，两边一起暴露，补 `test/ops.test.js` 和 `test/cli-mcp.test.js`。
- 共享常量在 `src/core.js`：`DEFAULT_WINDOW`（横轴 9–22 点）、`DEFAULT_START`、`DEFAULT_DURATION`、`SNAP`、`PALETTES`（配色选项由它生成）。不要在别处再写一遍。
- 数据位置在 JS 与 Swift 各有一份：`src/datafile.js` 与 `mac/main.swift`（~/Library/Application Support/TodoGantt），存储键 `todo-gantt:v1` 在 `src/store.js`。改一处要同步另一处。存档格式改结构时提高 `core.js` 里的 `STATE_VERSION`，并在 `parseState` 里兼容旧数据。
- 读写 data.json 的规矩（README「agent 支路的安全设计」）：App（`mac/main.swift` 的 `save`）与 CLI / MCP（`src/datafile.js`）共用 `data.json.lock`；App 写前比对文件、被外部改过就交给页面 `externalUpdate(文件, 上次见到的, true)` 三方合并（`core.mergeThreeWay`）后再写；任何一方读不出文件都不得覆盖它。改动这条链路要补 `test/core.test.js`、`test/store.test.js`、`test/cli-mcp.test.js` 的用例，并用 `TODO_GANTT_WATCH_DELAY` 在 App 里复现一次「同时写」。
- 用户输入一律走 `textContent`（`src/dom.js` 的 `h()`），不要拼 innerHTML。
- CSS 类名约定：`is-*` 持续状态（is-done / is-today / is-selected），`s-*` 任务状态（s-done / s-active / s-overdue / s-upcoming），`c0`～`c7` 分类颜色，交互中的临时状态用短名（hl、picked、flash、dragging、narrow）。
- 日期选择用自绘的 `src/calendar.js`，不要用 `<input type=date>`：在 WKWebView 里系统日历选完不会收起。
- 版本号只改 `package.json`，构建时写进 Info.plist。

## 改完要做
1. `npm test`。
2. 动了界面：`PLAYWRIGHT_CORE=<playwright-core 目录> npm run e2e`（本机可用 ~/github/resume-studio/node_modules/playwright-core），并用 README「开发与测试」里的自检截图看日视图、周视图、深色。截图一定要指定临时 `TODO_GANTT_DATA_DIR`，别碰用户真实数据。
3. `npm run mac:install` 后重启 App（`osascript -e 'tell application id "local.todogantt.app" to quit'` 再 `open ~/Applications/时段待办.app`）。
4. 一句话解析改动：把用户给的例句加进 `test/nlp.test.js`。
5. 提交信息用中文，一句话说清改了什么。

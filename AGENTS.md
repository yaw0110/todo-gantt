# todo-gantt — agent 须知

- 交付形态是 Mac App（`mac/main.swift` 外壳 + 包内页面），用户不要网页版；`npm start` 只作调试用。
- 要往用户的待办里写任务：用 `todo-gantt` CLI（`todo-gantt help`）或 MCP 工具，不要直接手改 data.json。
- CLI / MCP 的逻辑在 `src/ops.js`，加功能时两边一起暴露，并在 `test/ops.test.js`、`test/cli-mcp.test.js` 补测试。
- 零依赖、无构建：不要引入 npm 依赖或打包工具，除非用户明确要求。
- 逻辑放纯函数模块（`src/core.js`、`src/nlp.js`）并在 `test/` 补测试；DOM 只在 `gantt.js` / `app.js`。
- 一句话解析改动后，把用户给的例句加进 `test/nlp.test.js`。
- 用户输入一律走 `textContent`（`src/dom.js` 的 `h()`），不要拼 innerHTML。
- 改完：`npm test`；`npm run mac` 后用自检截图看界面：
  `TODO_GANTT_DATA_DIR=<临时目录> TODO_GANTT_QUERY='?demo' TODO_GANTT_SNAPSHOT=<out.png> [TODO_GANTT_EVAL='todoApp.setView("week")'] dist/时段待办.app/Contents/MacOS/TodoGantt`
  （截完自动退出；务必指定临时 DATA_DIR，别碰用户真实数据 ~/Library/Application Support/TodoGantt）。
- 存档格式（`todo-gantt:v1`）改结构时提高 `STATE_VERSION` 并在 `parseState` 里兼容旧数据。
- 提交信息用中文，一句话说清改了什么。

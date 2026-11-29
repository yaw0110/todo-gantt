# todo-gantt — agent 须知

- 零依赖、无构建：不要引入 npm 依赖或打包工具，除非用户明确要求。
- 逻辑放 `src/core.js`（纯函数）并在 `test/` 补测试；DOM 只在 `gantt.js` / `app.js`。
- 用户输入一律走 `textContent`（`src/dom.js` 的 `h()`），不要拼 innerHTML。
- 改动后跑 `npm test`；动了界面就用 `npm start` 打开 `/?demo` 看一眼日视图、周视图、深色和 400px 宽度。
- 存档格式（`todo-gantt:v1`）改结构时提高 `STATE_VERSION` 并在 `parseState` 里兼容旧数据。
- 提交信息用中文，一句话说清改了什么。

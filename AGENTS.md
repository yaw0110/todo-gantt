# todo-gantt — agent 须知

## 要往用户的待办里写东西时
用 `todo-gantt` CLI（`todo-gantt --help`）或 MCP 工具，不要直接手改 data.json。

## 分层（`test/architecture.test.js` 自动检查，违规会失败）
只允许向下依赖：**domain ← web / node ← bin**（README「架构」有图和模块表）。

- **`src/domain/`**：纯逻辑，浏览器和 Node 共用。不碰 DOM、存储、进程、网络，不引 `node:`。依赖方向固定 `time → dates → task → state`，`nlp / format / report` 只依赖它们，`ops` 最上。新增 / 删除模块要同步 `architecture.test.js` 里的依赖表。
- **`src/web/`**：页面。只依赖 domain。`app.js` 是唯一装配点；`ui/*` 每个模块是 `setupXxx(app)` 或 `renderXxx(app, …)`，**互不引用**，只通过共享的 `app`（`store`、`selected`、`toast`、`goTo`、`showDay`、`render`、`openEditor`、`toggleDone`、`undo`）协作；除 `app.js` 外不得直接给 `app.selected` 赋值。宿主差异（服务模式 / 原生桥 / 浏览器）只在 `platform.js` / `remote.js`。
- **`src/node/`**：文件读写、MCP、服务。只依赖 domain，页面不得引用；服务只对外提供 `src/web` 和 `src/domain`，App 包里也不带 `src/node`。
- **`bin/`**：CLI 入口，保持薄：解析参数 → 调 domain / node → 打印。
- 单个源文件不超过 400 行，超了就按职责拆。不要新建「万能模块」（原来的 core.js 就是这么拆掉的）。
- 加功能放哪：
  - 任务相关的规则 / 计算 → domain 里最贴近的模块（先想清楚是 time、dates、task 还是新模块），补 `test/` 单元测试。
  - CLI / MCP / 服务都要用的操作 → `ops.js`（报表参数解析在 `ops.runReport`，不要在各入口各写一遍），三边一起暴露，补 `test/ops.test.js`、`test/cli-mcp.test.js`。
  - 一块新界面 → `src/web/ui/` 新建一个模块，在 `app.js` 里接上，不要让它引用别的 ui 模块。

## 其它约定
- 交付形态是 Mac App（`mac/main.swift` + 包内页面）。用户不要网页版；`npm start` 只作调试。
- 零依赖、无构建：不引入 npm 依赖或打包工具，除非用户明确要求。e2e 需要的 playwright-core 由环境变量指向，不写进 package.json。
- 共享常量在 domain：`DEFAULT_WINDOW`（横轴 9–22 点）、`DEFAULT_START` 在 `task.js`，`DEFAULT_DURATION`、`SNAP` 在 `time.js`，`PALETTES` 在 `state.js`。不要在别处再写一遍。
- 数据位置在 JS 与 Swift 各有一份：`src/node/datafile.js` 与 `mac/main.swift`（~/Library/Application Support/TodoGantt），存储键 `todo-gantt:v1` 在 `src/web/store.js`。改一处要同步另一处。存档格式改结构时提高 `state.js` 里的 `STATE_VERSION`，并在 `parseState` 里兼容旧数据。
- 读写 data.json 的规矩（README「agent 支路的安全设计」）：App（`mac/main.swift` 的 `save`）与 CLI / MCP（`src/node/datafile.js`）共用 `data.json.lock`；App 写前比对文件，被外部改过就交给页面 `externalUpdate(文件, 上次见到的, true)` 三方合并（`state.mergeThreeWay`）后再写；任何一方读不出文件都不得覆盖它。改动这条链路要补 `test/domain.test.js`、`test/store.test.js`、`test/cli-mcp.test.js` 的用例，并用 `TODO_GANTT_WATCH_DELAY` 在 App 里复现一次「同时写」。
- 服务（`src/node/server.js`）：除健康检查、登录页、PWA 清单 / 图标外一律要口令；静态文件只放行 `src/web`、`src/domain` 和 PWA 文件；页面写入走版本号比对（409 → 页面三方合并）。改接口要补 `test/server.test.js` 和 `test/e2e/server.mjs`。
- Docker：基础镜像可用 `NODE_IMAGE` 换镜像站（本机拉不到 Docker Hub 时用 `docker.m.daocloud.io/library/node:22-alpine`）；镜像里不放测试、mac、脚本。
- 用户输入一律走 `textContent`（`src/web/dom.js` 的 `h()`），不要拼 innerHTML。
- CSS 类名约定：`is-*` 持续状态（is-done / is-today / is-selected），`s-*` 任务状态（s-done / s-active / s-overdue / s-upcoming），`c0`～`c7` 分类颜色，交互中的临时状态用短名（hl、picked、flash、dragging、narrow）。
- 日期选择用自绘的 `src/web/calendar.js`，不要用 `<input type=date>`：在 WKWebView 里系统日历选完不会收起。
- 版本号只改 `package.json`，构建时写进 Info.plist。

## 发布与 CI
- CI（`.github/workflows/ci.yml`）每次推送 / PR 跑：单元测试、三平台 CLI 单文件打包冒烟、Mac App 通用包构建、Docker 镜像构建 + 启动冒烟。
- 发布（`release.yml`）：改 `package.json` 版本 → 提交 → 打同名 tag `vX.Y.Z` 并推送，Actions 自动出 Mac App zip、三平台 CLI、sha256、Docker 多架构镜像并建 Release；tag 必须等于 package.json 版本，否则失败。Actions 页手动运行 Release 默认只打包演练，不发布。
- CLI 单文件（Node SEA）由 `scripts/build-cli.mjs` 生成：入口 `bin/todo-gantt.js` 里不要用只在 ESM 下才有的运行时文件读取（单文件版里没有源码文件），新增读文件的地方要考虑这一点；`serve` 在单文件版里被禁用。
- 打包用到的 esbuild / postject 只在 CI 里用 npx 临时拉取并固定版本，不进 package.json。

## 改完要做
1. `npm test`（含架构规则和服务测试）。动了服务 / Dockerfile：`docker build --build-arg NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine -t todo-gantt:test .` 后跑起来验一遍。
2. 动了界面：`PLAYWRIGHT_CORE=<playwright-core 目录> npm run e2e`（任意装了 playwright-core 的目录；一次性安装：`npm i --prefix /tmp/pw playwright-core`，再 `PLAYWRIGHT_CORE=/tmp/pw/node_modules/playwright-core`），并用 README「开发与测试」里的自检截图看日视图、周视图、报表、深色。截图一定要指定临时 `TODO_GANTT_DATA_DIR`，别碰用户真实数据。
3. `npm run mac:install` 后重启 App（`osascript -e 'tell application id "local.todogantt.app" to quit'` 再 `open ~/Applications/时段待办.app`）。
4. 一句话解析改动：把用户给的例句加进 `test/nlp.test.js`。
5. 提交信息用中文，一句话说清改了什么。

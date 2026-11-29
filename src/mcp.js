// MCP 服务（stdio，按行 JSON-RPC），零依赖。让 agent 直接读写「时段待办」的任务。
import readline from 'node:readline';
import { dataFile, mutate, readState } from './datafile.js';
import { addTask, formatTask, listTasks, parseTaskText, postpone, removeBatch, removeTask, taskJSON, updateTask } from './ops.js';
import { parseDateText } from './nlp.js';
import { dateLabel, formatDuration, formatHM, toDateKey } from './core.js';
import { REPORT_PERIODS, buildReport, reportMarkdown, reportRange } from './report.js';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_BATCH = 100; // add_tasks 一次最多新建这么多，防止误操作把 App 塞爆

const INSTRUCTIONS = `「时段待办」是用户的 Mac 待办 App：每个任务占一天里的一个时间段，用甘特图展示。
- 写入后 App 会自动刷新界面，用户可在 App 里撤销。
- 日期：YYYY-MM-DD，或 today / tomorrow / 今天 / 明天 / 周三 / 下周一。时间：24 小时制 HH:MM。
- 新建优先用结构化字段（title + date + start + end/duration_minutes）；也可以只给 text，用中文一句话（如「明天上午10点 和产品开会 1小时 #工作」），不确定时先用 parse_task 预览。
- 常用分类：工作 / 学习 / 运动 / 生活（固定颜色），不填会按标题关键词自动猜。
- 改 / 删 / 完成任务用 id（list_tasks 返回），也可以用唯一的完整标题。
- 动手前可先 list_tasks 看当天已有安排，避免时间冲突。
- 每次写入前都会自动留快照（数据目录下 backups/），用户可以用 CLI「todo-gantt restore」找回。`;

const taskFields = {
  text: { type: 'string', description: '中文一句话，含日期 / 时间 / 时长 / #分类，如「周三下午3-5点 需求评审 #工作」。给了 text 时下面的字段用于覆盖解析结果' },
  title: { type: 'string', description: '任务标题（不用 text 时必填）' },
  date: { type: 'string', description: '日期：YYYY-MM-DD / today / tomorrow / 明天 / 周三；默认今天' },
  start: { type: 'string', description: '开始时间 HH:MM；默认接在当天最后一个任务之后' },
  end: { type: 'string', description: '结束时间 HH:MM' },
  duration_minutes: { type: 'number', description: '时长（分钟），没给 end 时使用，默认 60' },
  category: { type: 'string', description: '分类，如 工作 / 学习 / 运动 / 生活' },
  note: { type: 'string', description: '备注' },
};

const text = (s) => ({ content: [{ type: 'text', text: s }] });
const err = (s) => ({ content: [{ type: 'text', text: s }], isError: true });
const json = (obj) => `\n\n\`\`\`json\n${JSON.stringify(obj, null, 2)}\n\`\`\``;

function makeTools(file, clock = () => new Date()) {
  return [
    {
      name: 'add_task',
      title: '新建任务',
      description: '在时段待办里新建一个时间段任务。',
      inputSchema: { type: 'object', properties: taskFields },
      run(args) {
        const now = clock();
        const r = mutate(file, (tasks) => addTask(tasks, { ...args, source: 'mcp' }, now));
        if (r.error) return err(r.error);
        return text(`已添加：${formatTask(r.task, now)}${json(taskJSON(r.task, now))}`);
      },
    },
    {
      name: 'add_tasks',
      title: '批量新建任务',
      description: `一次新建多个任务（例如排好一整天的计划），最多 ${MAX_BATCH} 个。全部校验通过才写入，任何一条出错都不写。`,
      inputSchema: {
        type: 'object',
        properties: { tasks: { type: 'array', items: { type: 'object', properties: taskFields }, description: '任务列表，每项字段同 add_task' } },
        required: ['tasks'],
      },
      run(args) {
        const now = clock();
        const items = Array.isArray(args.tasks) ? args.tasks : [];
        if (!items.length) return err('tasks 不能为空');
        if (items.length > MAX_BATCH) return err(`一次最多新建 ${MAX_BATCH} 个任务，请分批`);
        const added = [];
        const r = mutate(file, (tasks) => {
          let cur = tasks;
          for (const [i, item] of items.entries()) {
            const one = addTask(cur, { ...item, source: 'mcp' }, now);
            if (one.error) return { error: `第 ${i + 1} 项：${one.error}（全部未写入）` };
            cur = one.tasks;
            added.push(one.task);
          }
          return { tasks: cur };
        });
        if (r.error) return err(r.error);
        return text(`已添加 ${added.length} 项：\n${added.map((t) => formatTask(t, now)).join('\n')}${json(added.map((t) => taskJSON(t, now)))}`);
      },
    },
    {
      name: 'list_tasks',
      title: '查看任务',
      description: '查看某天 / 某周 / 某段日期的任务，按时间排序。',
      inputSchema: {
        type: 'object',
        properties: {
          date: { type: 'string', description: '哪一天（默认今天）；week=true 时表示这一天所在的周' },
          week: { type: 'boolean', description: '查整周（周一到周日）' },
          from: { type: 'string', description: '起始日期（含）' },
          to: { type: 'string', description: '结束日期（含）' },
          include_done: { type: 'boolean', description: '是否包含已完成，默认 true' },
        },
      },
      annotations: { readOnlyHint: true },
      run(args) {
        const now = clock();
        const { tasks } = readState(file);
        const r = listTasks(tasks, { date: args.date, week: args.week, from: args.from, to: args.to, includeDone: args.include_done !== false }, now);
        if (r.error) return err(r.error);
        const span = r.from === r.to ? dateLabel(r.from) : `${dateLabel(r.from)} ～ ${dateLabel(r.to)}`;
        const body = r.tasks.length ? r.tasks.map((t) => formatTask(t, now)).join('\n') : '（没有任务）';
        return text(`${span}，共 ${r.tasks.length} 项：\n${body}${json(r.tasks.map((t) => taskJSON(t, now)))}`);
      },
    },
    {
      name: 'update_task',
      title: '修改任务',
      description: '修改任务的标题、日期、时间、分类、备注或完成状态。只给 start 时保持时长整体平移。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: '任务 id（或至少 4 位的 id 前缀，或唯一的完整标题）' },
          where_date: { type: 'string', description: '用标题定位且重名时，限定在这一天（YYYY-MM-DD）' },
          ...Object.fromEntries(Object.entries(taskFields).filter(([k]) => k !== 'text')),
          done: { type: 'boolean', description: '是否已完成' },
        },
        required: ['id'],
      },
      run(args) {
        const now = clock();
        const { id, ...patch } = args;
        if (patch.where_date) patch.where_date = parseDateText(patch.where_date, now) ?? patch.where_date;
        const r = mutate(file, (tasks) => updateTask(tasks, id, patch, now));
        if (r.error) return err(r.error);
        return text(`已修改：\n  之前 ${formatTask(r.before, now)}\n  之后 ${formatTask(r.task, now)}${json(taskJSON(r.task, now))}`);
      },
    },
    {
      name: 'complete_task',
      title: '标记完成',
      description: '把任务标记为已完成（done=false 则取消完成）。',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: '任务 id / 前缀 / 唯一标题' }, done: { type: 'boolean', description: '默认 true' } },
        required: ['id'],
      },
      run(args) {
        const now = clock();
        const r = mutate(file, (tasks) => updateTask(tasks, args.id, { done: args.done !== false }, now));
        if (r.error) return err(r.error);
        return text(`${r.task.done ? '已完成' : '已取消完成'}：${formatTask(r.task, now)}`);
      },
    },
    {
      name: 'delete_task',
      title: '删除任务',
      description: '删除一个任务（用户可在 App 里撤销）。',
      inputSchema: { type: 'object', properties: { id: { type: 'string', description: '任务 id / 前缀 / 唯一标题' } }, required: ['id'] },
      annotations: { destructiveHint: true },
      run(args) {
        const now = clock();
        const r = mutate(file, (tasks) => removeTask(tasks, args.id));
        if (r.error) return err(r.error);
        return text(`已删除：${formatTask(r.task, now)}`);
      },
    },
    {
      name: 'delete_tasks',
      title: '批量删除',
      description: '批量删除：给 ids，或给 date（+week）与时间段 start/end（与该时段有交集的任务都删）；删整天需明确 whole_day=true。建议先 dry_run=true 看清会删哪些。用户可在 App 里撤销。',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' }, description: '任务 id / 前缀 / 唯一标题列表' },
          date: { type: 'string', description: '哪一天，默认今天' },
          week: { type: 'boolean', description: '作用于 date 所在整周的每一天' },
          start: { type: 'string', description: '时间段开始 HH:MM' },
          end: { type: 'string', description: '时间段结束 HH:MM' },
          whole_day: { type: 'boolean', description: '删除整天（不限时间段）' },
          dry_run: { type: 'boolean', description: '只预览，不删除' },
        },
      },
      annotations: { destructiveHint: true },
      run(args) {
        const now = clock();
        const r = mutate(file, (tasks) => removeBatch(tasks, args, now));
        if (r.error) return err(r.error);
        const list = r.removed.map((t) => formatTask(t, now)).join('\n');
        if (!r.removed.length) return text('没有符合条件的任务，未删除任何内容');
        return text(`${r.dryRun ? `将删除（预览，未执行）` : '已删除'} ${r.removed.length} 项：\n${list}${json(r.removed.map((t) => taskJSON(t, now)))}`);
      },
    },
    {
      name: 'postpone_unfinished',
      title: '顺延未完成',
      description: '把某天（默认今天）所有未完成的任务挪到第二天，时间段不变。',
      inputSchema: { type: 'object', properties: { date: { type: 'string', description: '哪一天，默认今天' } } },
      run(args) {
        const now = clock();
        const d = args.date ? parseDateText(args.date, now) : toDateKey(now);
        if (!d) return err(`看不懂日期「${args.date}」`);
        const r = mutate(file, (tasks) => postpone(tasks, d));
        return text(r.moved ? `已把 ${dateLabel(d)} 的 ${r.moved} 项未完成任务顺延到 ${dateLabel(r.to)}` : `${dateLabel(d)} 没有未完成的任务`);
      },
    },
    {
      name: 'get_report',
      title: '分析报表',
      description: '一段时间的分析报表：时间按分类分布、计划 vs 完成、完成率、过时未完成、最忙时段、每日趋势、App 与 agent 写入的对比，并和上一周期比较。返回中文结论 + Markdown 报表 + 结构化数据，可直接用来写周报 / 复盘。',
      inputSchema: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: Object.keys(REPORT_PERIODS), description: '周期：week 本周（默认）/ month 本月 / last7 近 7 天 / last30 近 30 天' },
          date: { type: 'string', description: '参考日期（默认今天），如 2026-11-20 表示那一周 / 那个月' },
          from: { type: 'string', description: '自定义起始日期（与 to 一起用时忽略 period）' },
          to: { type: 'string', description: '自定义结束日期' },
        },
      },
      annotations: { readOnlyHint: true },
      run(args) {
        const now = clock();
        const { tasks } = readState(file);
        const base = args.date ? parseDateText(args.date, now) : toDateKey(now);
        if (!base) return err(`看不懂日期「${args.date}」`);
        let range = reportRange(args.period in REPORT_PERIODS ? args.period : 'week', base);
        if (args.from || args.to) {
          const from = parseDateText(args.from ?? args.to, now);
          const to = parseDateText(args.to ?? args.from, now);
          if (!from || !to) return err('from / to 日期看不懂');
          range = { from, to };
        }
        try {
          const r = buildReport(tasks, { from: range.from, to: range.to, now });
          return text(`${reportMarkdown(r)}${json(r)}`);
        } catch (e) {
          return err(e.message);
        }
      },
    },
    {
      name: 'parse_task',
      title: '预览一句话解析',
      description: '只预览一句话会被解析成什么（日期 / 时间 / 标题 / 分类），不写入。',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string' }, date: { type: 'string', description: '没写日期时默认落在哪天，默认今天' } },
        required: ['text'],
      },
      annotations: { readOnlyHint: true },
      run(args) {
        const now = clock();
        const { tasks } = readState(file);
        const base = args.date ? parseDateText(args.date, now) : toDateKey(now);
        if (!base) return err(`看不懂日期「${args.date}」`);
        const r = parseTaskText(tasks, args.text, { now, baseDate: base });
        if (r.error) return err(r.error);
        return text(`${dateLabel(r.date)} ${formatHM(r.start)}–${formatHM(r.end)}（${formatDuration(r.end - r.start)}） ${r.title}`
          + `${r.category ? ` #${r.category}${r.categoryInferred ? '（猜的）' : ''}` : ''}${r.timeGiven ? '' : '（未写时间，自动排）'}`
          + json({ title: r.title, date: r.date, start: formatHM(r.start), end: formatHM(r.end), category: r.category }));
      },
    },
  ];
}

/**
 * MCP 消息处理（与传输无关）：handle(JSON-RPC 消息) → 回复对象，通知返回 null。
 * stdio（本机 agent）与 HTTP（服务里的 /mcp，远程 agent）共用。
 */
export function createMcpHandler({ version, file = dataFile() } = {}) {
  const tools = makeTools(file);
  const reply = (id, body) => ({ jsonrpc: '2.0', id, ...body });
  return function handle(msg) {
    if (!msg || typeof msg !== 'object') return reply(null, { error: { code: -32600, message: 'Invalid Request' } });
    const { id, method, params } = msg;
    if (id === undefined || id === null) return null; // 通知，不回
    try {
      if (method === 'initialize') {
        const asked = params?.protocolVersion;
        return reply(id, {
          result: {
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'todo-gantt', title: '时段待办', version },
            instructions: INSTRUCTIONS,
          },
        });
      }
      if (method === 'ping') return reply(id, { result: {} });
      if (method === 'tools/list') return reply(id, { result: { tools: tools.map(({ run, ...t }) => t) } });
      if (method === 'tools/call') {
        const tool = tools.find((t) => t.name === params?.name);
        if (!tool) return reply(id, { error: { code: -32602, message: `未知工具：${params?.name}` } });
        return reply(id, { result: tool.run(params.arguments ?? {}) });
      }
      if (method === 'resources/list') return reply(id, { result: { resources: [] } });
      if (method === 'prompts/list') return reply(id, { result: { prompts: [] } });
      return reply(id, { error: { code: -32601, message: `Method not found: ${method}` } });
    } catch (e) {
      if (method === 'tools/call') return reply(id, { result: err(`出错：${e.message}`) });
      return reply(id, { error: { code: -32603, message: e.message } });
    }
  };
}

/** stdio 传输：一行一条 JSON-RPC */
export function startMcp({ version, file = dataFile(), input = process.stdin, output = process.stdout } = {}) {
  const handle = createMcpHandler({ version, file });
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const res = handle(msg);
    if (res) output.write(`${JSON.stringify(res)}\n`);
  });
  return rl;
}

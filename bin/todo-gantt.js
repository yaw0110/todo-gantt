#!/usr/bin/env node
// 时段待办 CLI：读写 Mac App 的数据文件；`todo-gantt mcp` 以 MCP 服务运行。
import fs from 'node:fs';
import { backupDir, dataFile, listBackups, mutate, readState, restoreBackup } from '../src/datafile.js';
import { addTask, formatTask, listTasks, parseTaskText, postpone, removeBatch, removeTask, taskJSON, updateTask } from '../src/ops.js';
import { parseDateText } from '../src/nlp.js';
import { dateLabel, formatDuration, formatHM, toDateKey } from '../src/core.js';
import { startMcp } from '../src/mcp.js';
import { startServer } from '../server/index.js';
import { REPORT_PERIODS, buildReport, reportMarkdown, reportRange } from '../src/report.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

const HELP = `时段待办 CLI ${VERSION}（数据与 Mac App 共用，App 开着会自动刷新）

用法：
  todo-gantt add "明天上午10点 和产品开会 1小时 #工作"       一句话新建
  todo-gantt add --title 写周报 --date 周三 --start 9:00 --end 10:30 [--category 工作] [--note …]
  todo-gantt list [日期 | today | 明天 | week] [--from D --to D] [--undone]
  todo-gantt done <id|标题>         标记完成（undone 取消）
  todo-gantt update <id|标题> [--title …] [--date …] [--start HH:MM] [--end HH:MM] [--duration 分钟] [--category …] [--note …]
  todo-gantt rm <id|标题>
  todo-gantt rm --date 今天 --start 9:00 --end 12:00 [--week] [--dry-run]   按时间段批量删（与时段有交集的都删）
  todo-gantt rm --date 明天 --whole-day [--dry-run]                        删整天
  todo-gantt rm --ids a1b2,c3d4,写周报 [--dry-run]                        按 id 批量删
  todo-gantt postpone [日期]        把那天未完成的挪到第二天
  todo-gantt parse "一句话"         只预览解析结果，不写入
  todo-gantt report [week|month|last7|last30] [--date D] [--from D --to D]   分析报表（Markdown；--json 给结构化数据）
  todo-gantt backups                最近的自动快照（每次 CLI / MCP 写入前留一份，保留 30 份）
  todo-gantt restore <快照名>       用某个快照恢复（本身也会先留快照，App 开着时可撤销）
  todo-gantt path                   打印数据文件位置
  todo-gantt mcp                    以 MCP（stdio）服务运行，给 agent 用
  todo-gantt serve [--port 8080] [--host 0.0.0.0]   启动服务（多端同步 + 远程 MCP，Docker 里就是它）

通用选项：--json 输出 JSON；环境变量 TODO_GANTT_DATA_DIR 换数据目录（默认 ~/Library/Application Support/TodoGantt）
id 可以只写前 4 位以上；日期可写 YYYY-MM-DD / today / tomorrow / 今天 / 明天 / 周三 / 下周一 / 12月1号`;

function parseArgs(argv) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split(/=(.*)/s);
      const key = k.replace(/-/g, '_');
      if (v !== undefined) opt[key] = v;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--') && !['json', 'undone', 'week', 'help', 'done', 'dry_run', 'whole_day'].includes(key)) opt[key] = argv[++i];
      else opt[key] = true;
    } else {
      pos.push(a);
    }
  }
  return { pos, opt };
}

const [cmd = 'help', ...rest] = process.argv.slice(2);
const { pos, opt } = parseArgs(rest);
const file = dataFile();
const now = new Date();
const out = (human, data) => console.log(opt.json ? JSON.stringify(data, null, 2) : human);
function die(msg) {
  if (opt.json) console.log(JSON.stringify({ error: msg }));
  else console.error(`✗ ${msg}`);
  process.exit(1);
}
const check = (r) => (r.error ? die(r.error) : r);
const fields = () => ({
  title: opt.title, date: opt.date, start: opt.start, end: opt.end,
  duration_minutes: opt.duration ?? opt.duration_minutes, category: opt.category, note: opt.note,
});

try {
  switch (cmd) {
    case 'add': {
      const input = { ...fields(), text: pos.join(' ') || undefined };
      const r = check(mutate(file, (tasks) => addTask(tasks, { ...input, source: 'cli' }, now)));
      out(`✓ 已添加  ${formatTask(r.task, now)}`, taskJSON(r.task, now));
      break;
    }
    case 'list':
    case 'ls': {
      const word = pos.join(' ');
      const q = { includeDone: !opt.undone, from: opt.from, to: opt.to, week: opt.week || word === 'week' || word === '本周' };
      if (word && !['week', '本周'].includes(word)) q.date = word;
      const r = check(listTasks(readState(file).tasks, q, now));
      const span = r.from === r.to ? dateLabel(r.from) : `${dateLabel(r.from)} ～ ${dateLabel(r.to)}`;
      out(`${span}  ${r.tasks.length} 项\n${r.tasks.map((t) => formatTask(t, now)).join('\n') || '（没有任务）'}`,
        { from: r.from, to: r.to, tasks: r.tasks.map((t) => taskJSON(t, now)) });
      break;
    }
    case 'done':
    case 'undone': {
      if (!pos.length) die('要指定任务 id 或标题');
      const r = check(mutate(file, (tasks) => updateTask(tasks, pos.join(' '), { done: cmd === 'done' }, now)));
      out(`✓ ${cmd === 'done' ? '已完成' : '已取消完成'}  ${formatTask(r.task, now)}`, taskJSON(r.task, now));
      break;
    }
    case 'update':
    case 'edit': {
      if (!pos.length) die('要指定任务 id 或标题');
      const patch = Object.fromEntries(Object.entries(fields()).filter(([, v]) => v !== undefined));
      if (opt.done !== undefined) patch.done = opt.done !== 'false';
      if (!Object.keys(patch).length) die('没有要改的字段，见 todo-gantt help');
      const r = check(mutate(file, (tasks) => updateTask(tasks, pos.join(' '), patch, now)));
      out(`✓ 已修改\n  之前 ${formatTask(r.before, now)}\n  之后 ${formatTask(r.task, now)}`, taskJSON(r.task, now));
      break;
    }
    case 'rm':
    case 'delete': {
      if (opt.ids || opt.date || opt.start || opt.end || opt.whole_day || opt.week) {
        const q = {
          ids: typeof opt.ids === 'string' ? opt.ids.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : undefined,
          date: opt.date, week: Boolean(opt.week), start: opt.start, end: opt.end,
          whole_day: Boolean(opt.whole_day), dry_run: Boolean(opt.dry_run),
        };
        const r = check(mutate(file, (tasks) => removeBatch(tasks, q, now)));
        const head = r.removed.length ? `${r.dryRun ? '将删除（预览；去掉 --dry-run 才真正删除）' : '✓ 已删除'} ${r.removed.length} 项` : '没有符合条件的任务';
        out(`${head}\n${r.removed.map((t) => formatTask(t, now)).join('\n')}`.trim(), { dry_run: r.dryRun, removed: r.removed.map((t) => taskJSON(t, now)) });
        break;
      }
      if (!pos.length) die('要指定任务 id 或标题');
      const r = check(mutate(file, (tasks) => removeTask(tasks, pos.join(' '))));
      out(`✓ 已删除  ${formatTask(r.task, now)}`, taskJSON(r.task, now));
      break;
    }
    case 'postpone': {
      const d = pos.length ? parseDateText(pos.join(' '), now) : toDateKey(now);
      if (!d) die(`看不懂日期「${pos.join(' ')}」`);
      const r = mutate(file, (tasks) => postpone(tasks, d));
      out(r.moved ? `✓ 已把 ${r.moved} 项顺延到 ${dateLabel(r.to)}` : `${dateLabel(d)} 没有未完成的任务`, { moved: r.moved, from: d, to: r.to });
      break;
    }
    case 'parse': {
      const { tasks } = readState(file);
      const base = opt.date ? parseDateText(opt.date, now) : toDateKey(now);
      const r = check(parseTaskText(tasks, pos.join(' '), { now, baseDate: base ?? undefined }));
      out(`${dateLabel(r.date)}  ${formatHM(r.start)}–${formatHM(r.end)}（${formatDuration(r.end - r.start)}）  ${r.title}${r.category ? `  #${r.category}${r.categoryInferred ? '（猜的）' : ''}` : ''}`,
        { title: r.title, date: r.date, start: formatHM(r.start), end: formatHM(r.end), category: r.category });
      break;
    }
    case 'report': {
      const period = pos[0] ?? 'week';
      if (!(period in REPORT_PERIODS)) die(`周期只能是 ${Object.keys(REPORT_PERIODS).join(' / ')}`);
      const base = opt.date ? parseDateText(opt.date, now) : toDateKey(now);
      if (!base) die(`看不懂日期「${opt.date}」`);
      let range = reportRange(period, base);
      if (opt.from || opt.to) {
        const from = parseDateText(opt.from ?? opt.to, now);
        const to = parseDateText(opt.to ?? opt.from, now);
        if (!from || !to) die('--from / --to 日期看不懂');
        range = { from, to };
      }
      const r = buildReport(readState(file).tasks, { from: range.from, to: range.to, now });
      if (opt.json) console.log(JSON.stringify(r, null, 2));
      else process.stdout.write(reportMarkdown(r));
      break;
    }
    case 'backups': {
      const list = listBackups(file);
      const fmt = (b) => `${b.name}  ${b.time.toLocaleString('zh-CN', { hour12: false })}  ${b.tasks == null ? '（读不出来）' : `${b.tasks} 项`}`;
      out(list.length ? `${backupDir(file)}\n${list.map(fmt).join('\n')}` : '还没有快照（CLI / MCP 写入前才会留）', list);
      break;
    }
    case 'restore': {
      if (!pos[0]) die('要指定快照名，见 todo-gantt backups');
      const r = check(restoreBackup(file, pos[0]));
      out(`✓ 已用 ${pos[0]} 恢复，共 ${r.restored} 项`, { restored: r.restored, from: pos[0] });
      break;
    }
    case 'path':
      console.log(file);
      break;
    case 'mcp':
      startMcp({ version: VERSION, file });
      break;
    case 'serve':
      startServer({ version: VERSION, port: Number(opt.port || process.env.PORT || 8080), host: opt.host || process.env.HOST || '0.0.0.0' });
      break;
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      break;
    case '--version':
    case '-v':
      console.log(VERSION);
      break;
    default:
      die(`未知命令：${cmd}\n\n${HELP}`);
  }
} catch (e) {
  die(e.message);
}

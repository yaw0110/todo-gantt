// 分析报表：纯函数，App / CLI / MCP / 服务共用。
// 统计一段日期内的任务：时间花在哪、计划 vs 完成、完成率、过时、最忙时段、每日趋势、App 与 agent 来源对比，
// 并和上一个同样长度的周期比较，给出几条中文结论。
import { formatDuration, formatHM } from './time.js';
import { addDays, dateLabel, isValidDateKey, parseDateKey, toDateKey, weekStart } from './dates.js';
import { isAgentSource, taskStatus } from './task.js';

export const REPORT_PERIODS = { week: '本周', month: '本月', last7: '近 7 天', last30: '近 30 天' };

/** 报表日期范围：period 为 week / month / last7 / last30，base 为参考日期 */
export function reportRange(period = 'week', base = toDateKey(new Date())) {
  if (period === 'month') {
    const d = parseDateKey(base);
    const from = toDateKey(new Date(d.getFullYear(), d.getMonth(), 1));
    const to = toDateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return { from, to, label: `${d.getMonth() + 1}月` };
  }
  if (period === 'last7' || period === 'last30') {
    const n = period === 'last7' ? 7 : 30;
    return { from: addDays(base, -(n - 1)), to: base, label: REPORT_PERIODS[period] };
  }
  const from = weekStart(base);
  return { from, to: addDays(from, 6), label: `${dateLabel(from).split(' ')[0]} 起的一周` };
}

/** 往前 / 往后挪一个周期 */
export function shiftRange(period, base, n) {
  if (period === 'month') {
    const d = parseDateKey(base);
    return toDateKey(new Date(d.getFullYear(), d.getMonth() + n, 1));
  }
  return addDays(base, n * (period === 'last30' ? 30 : 7));
}

function daysBetween(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function aggregate(list) {
  const plannedMin = list.reduce((s, t) => s + (t.end - t.start), 0);
  const doneList = list.filter((t) => t.done);
  const doneMin = doneList.reduce((s, t) => s + (t.end - t.start), 0);
  return { tasks: list.length, done: doneList.length, plannedMin, doneMin, completionRate: pct(doneList.length, list.length) };
}

/**
 * @param tasks 全部任务
 * @param {{ from: string, to: string, now?: Date }} opts
 */
export function buildReport(tasks, { from, to, now = new Date() }) {
  if (!isValidDateKey(from) || !isValidDateKey(to) || from > to) throw new Error('报表日期范围不对');
  const days = daysBetween(from, to);
  const inRange = tasks.filter((t) => t.date >= from && t.date <= to);

  const totals = aggregate(inRange);
  const overdueList = inRange.filter((t) => taskStatus(t, now) === 'overdue')
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start));
  totals.overdue = overdueList.length;
  totals.timeCompletionRate = pct(totals.doneMin, totals.plannedMin);
  totals.activeDays = new Set(inRange.map((t) => t.date)).size;

  const cats = new Map();
  for (const t of inRange) {
    const k = t.category || '未分类';
    if (!cats.has(k)) cats.set(k, []);
    cats.get(k).push(t);
  }
  const byCategory = [...cats.entries()]
    .map(([category, list]) => ({ category, ...aggregate(list), share: pct(aggregate(list).plannedMin, totals.plannedMin) }))
    .sort((a, b) => b.plannedMin - a.plannedMin);

  const byDay = days.map((date) => ({ date, ...aggregate(inRange.filter((t) => t.date === date)) }));

  // 每个整点小时里安排了多少分钟（跨小时的任务按实际覆盖分摊）
  const byHour = Array(24).fill(0);
  for (const t of inRange) {
    for (let h = Math.floor(t.start / 60); h < 24 && h * 60 < t.end; h++) {
      byHour[h] += Math.min(t.end, (h + 1) * 60) - Math.max(t.start, h * 60);
    }
  }
  const busiestHours = byHour.map((min, hour) => ({ hour, min })).filter((x) => x.min > 0)
    .sort((a, b) => b.min - a.min || a.hour - b.hour).slice(0, 3);

  const app = inRange.filter((t) => !isAgentSource(t.source ?? 'app'));
  const agent = inRange.filter((t) => isAgentSource(t.source ?? 'app'));
  const bySource = {
    app: aggregate(app),
    agent: { ...aggregate(agent), via: Object.fromEntries(['cli', 'mcp', 'api'].map((s) => [s, agent.filter((t) => t.source === s).length])) },
  };

  // 上一个同样长度的周期
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(from, -days.length);
  const prev = aggregate(tasks.filter((t) => t.date >= prevFrom && t.date <= prevTo));

  const report = {
    range: { from, to, days: days.length },
    totals,
    byCategory,
    byDay,
    byHour,
    busiestHours,
    bySource,
    overdue: overdueList.slice(0, 20).map((t) => ({ id: t.id, title: t.title, date: t.date, start: formatHM(t.start), end: formatHM(t.end), category: t.category })),
    previous: { from: prevFrom, to: prevTo, ...prev },
  };
  report.insights = insights(report);
  return report;
}

function insights(r) {
  const out = [];
  const { totals, byCategory, bySource, busiestHours, previous, byDay } = r;
  if (!totals.tasks) return ['这段时间没有安排任务。'];
  out.push(`共安排 ${totals.tasks} 项、${formatDuration(totals.plannedMin)}，完成 ${totals.done} 项（${totals.completionRate}%），按时长算完成 ${totals.timeCompletionRate}%。`);
  if (previous.tasks) {
    const d = totals.completionRate - previous.completionRate;
    if (d) out.push(`完成率比上一周期${d > 0 ? '提高' : '下降'} ${Math.abs(d)} 个百分点（上一周期 ${previous.completionRate}%）。`);
    const m = totals.plannedMin - previous.plannedMin;
    if (Math.abs(m) >= 60) out.push(`计划时长比上一周期${m > 0 ? '多' : '少'} ${formatDuration(Math.abs(m))}。`);
  }
  if (byCategory[0]) out.push(`时间主要花在「${byCategory[0].category}」，占计划时长的 ${byCategory[0].share}%。`);
  const weak = byCategory.filter((c) => c.tasks >= 2).sort((a, b) => a.completionRate - b.completionRate)[0];
  if (weak && weak.completionRate < totals.completionRate) out.push(`「${weak.category}」完成率最低（${weak.completionRate}%）。`);
  if (busiestHours.length) out.push(`最忙的时段是 ${busiestHours.map((b) => `${b.hour}–${b.hour + 1} 点`).join('、')}。`);
  const peak = [...byDay].sort((a, b) => b.plannedMin - a.plannedMin)[0];
  if (peak?.plannedMin) out.push(`安排最满的一天是 ${dateLabel(peak.date)}（${formatDuration(peak.plannedMin)}）。`);
  if (totals.overdue) out.push(`有 ${totals.overdue} 项已过时还没完成。`);
  if (bySource.agent.tasks) {
    out.push(`agent 写入 ${bySource.agent.tasks} 项（完成 ${bySource.agent.completionRate}%），App 里手动建 ${bySource.app.tasks} 项（完成 ${bySource.app.completionRate}%）。`);
  }
  return out;
}

/** Markdown 版报表（给 agent 读 / 贴进周报） */
export function reportMarkdown(r) {
  const { totals, range } = r;
  const lines = [
    `# 时段待办报表：${dateLabel(range.from)} ～ ${dateLabel(range.to)}（${range.days} 天）`,
    '',
    '## 结论',
    ...r.insights.map((s) => `- ${s}`),
    '',
    '## 总览',
    '| 指标 | 数值 |',
    '|---|---|',
    `| 任务数 | ${totals.tasks} |`,
    `| 已完成 | ${totals.done}（${totals.completionRate}%） |`,
    `| 计划时长 | ${formatDuration(totals.plannedMin)} |`,
    `| 已完成时长 | ${formatDuration(totals.doneMin)}（${totals.timeCompletionRate}%） |`,
    `| 已过时未完成 | ${totals.overdue} |`,
    `| 有安排的天数 | ${totals.activeDays} / ${range.days} |`,
  ];
  if (r.byCategory.length) {
    lines.push('', '## 按分类', '| 分类 | 任务 | 完成率 | 计划时长 | 占比 |', '|---|---|---|---|---|');
    for (const c of r.byCategory) lines.push(`| ${c.category} | ${c.tasks} | ${c.completionRate}% | ${formatDuration(c.plannedMin)} | ${c.share}% |`);
  }
  lines.push('', '## 来源', '| 来源 | 任务 | 完成率 | 计划时长 |', '|---|---|---|---|',
    `| App | ${r.bySource.app.tasks} | ${r.bySource.app.completionRate}% | ${formatDuration(r.bySource.app.plannedMin)} |`,
    `| agent（CLI ${r.bySource.agent.via.cli} / MCP ${r.bySource.agent.via.mcp} / 服务 ${r.bySource.agent.via.api}） | ${r.bySource.agent.tasks} | ${r.bySource.agent.completionRate}% | ${formatDuration(r.bySource.agent.plannedMin)} |`);
  if (r.overdue.length) {
    lines.push('', '## 过时未完成');
    for (const t of r.overdue) lines.push(`- ${dateLabel(t.date)} ${t.start}–${t.end} ${t.title}${t.category ? ` #${t.category}` : ''}`);
  }
  return `${lines.join('\n')}\n`;
}

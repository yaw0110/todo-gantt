// 任务的增删改查，供 CLI 与 MCP 共用。纯函数：输入任务数组，返回新数组，不碰文件。
import { DAY_MIN, DEFAULT_DURATION, parseHM } from './time.js';
import { addDays, toDateKey, weekDays } from './dates.js';
import { normalizeTask, postponeUnfinished, suggestStart, tasksInRange, tasksOn, uid } from './task.js';
import { inferCategory, parseDateText, parseQuickAdd } from './nlp.js';
import { formatTask } from './format.js';
import { REPORT_PERIODS, buildReport, reportRange } from './report.js';

const fail = (error) => ({ error });

function resolveDate(value, now) {
  if (value == null || value === '') return null;
  return parseDateText(value, now) ?? fail(`看不懂日期「${value}」，请用 YYYY-MM-DD、today、明天、周三 这类写法`);
}

function resolveTime(value, label) {
  if (value == null || value === '') return null;
  const v = parseHM(value);
  return v == null ? fail(`${label}「${value}」不是有效时间，请用 HH:MM`) : v;
}

/**
 * 解析一句话任务（页面、CLI、MCP 共用）：没写日期落在 baseDate（默认今天），
 * 没写时间就接在那天已有任务之后（今天则不早于现在）。
 */
export function parseTaskText(tasks, text, { now = new Date(), baseDate } = {}) {
  return parseQuickAdd(text, {
    now,
    baseDate: baseDate ?? toDateKey(now),
    startFor: (d) => suggestStart(tasksOn(tasks, d), d, now),
  });
}

/**
 * 新建一个任务。input 二选一：
 *   { text: '明天上午10点 和产品开会 1小时 #工作' }                       一句话
 *   { title, date?, start?, end?, duration_minutes?, category?, note? }  结构化
 * 结构化字段也可以和 text 一起给，用来覆盖解析结果。
 */
export function addTask(tasks, input = {}, now = new Date()) {
  const today = toDateKey(now);
  const date = resolveDate(input.date, now);
  if (date?.error) return date;
  let draft;
  if (input.text) {
    const r = parseTaskText(tasks, input.text, { now, baseDate: date ?? today });
    if (r.error) return r;
    draft = { title: r.title, date: date ?? r.date, start: r.start, end: r.end, category: r.category };
  } else {
    if (!String(input.title ?? '').trim()) return fail('需要 text（一句话）或 title');
    const d = date ?? today;
    draft = { title: String(input.title).trim(), date: d, start: suggestStart(tasksOn(tasks, d), d, now), end: null, category: '' };
  }
  const start = resolveTime(input.start, '开始时间');
  if (start?.error) return start;
  const end = resolveTime(input.end, '结束时间');
  if (end?.error) return end;
  const parsedDur = draft.end != null ? draft.end - draft.start : null;
  const dur = Number(input.duration_minutes ?? input.duration);
  if (start != null) draft.start = start;
  if (end != null) draft.end = end;
  else if (Number.isFinite(dur) && dur > 0) draft.end = draft.start + Math.round(dur);
  else draft.end = draft.start + (parsedDur ?? DEFAULT_DURATION);
  draft.end = Math.min(draft.end, DAY_MIN);
  if (draft.end <= draft.start) return fail('结束时间要晚于开始时间');
  if (input.category != null) draft.category = String(input.category);
  else if (!draft.category) draft.category = inferCategory(draft.title);
  const task = normalizeTask({
    ...draft, id: uid(), note: input.note ?? '', done: Boolean(input.done), createdAt: now.getTime(), source: input.source,
  });
  if (!task) return fail('任务内容不完整');
  return { tasks: [...tasks, task], task };
}

/** 按 id、id 前缀（至少 4 位）或完整标题找任务；标题重名时可用 date 缩小范围 */
export function findTask(tasks, ref, { date } = {}) {
  const key = String(ref ?? '').trim();
  if (!key) return fail('需要任务 id 或标题');
  const exact = tasks.find((t) => t.id === key);
  if (exact) return { task: exact };
  const scope = date ? tasks.filter((t) => t.date === date) : tasks;
  const byPrefix = key.length >= 4 ? scope.filter((t) => t.id.startsWith(key)) : [];
  if (byPrefix.length === 1) return { task: byPrefix[0] };
  const byTitle = scope.filter((t) => t.title === key);
  if (byTitle.length === 1) return { task: byTitle[0] };
  const matches = byPrefix.length ? byPrefix : byTitle;
  if (matches.length > 1) {
    return fail(`「${key}」对应 ${matches.length} 个任务，请用 id：\n${matches.map((t) => formatTask(t)).join('\n')}`);
  }
  return fail(`找不到任务「${key}」`);
}

/** 改任务。patch 可含 title / date / start / end / duration_minutes / category / note / done */
export function updateTask(tasks, ref, patch = {}, now = new Date()) {
  const found = findTask(tasks, ref, { date: patch.where_date });
  if (found.error) return found;
  const t = found.task;
  const next = { ...t };
  if (patch.title != null) next.title = String(patch.title);
  if (patch.date != null) {
    const d = resolveDate(patch.date, now);
    if (d?.error) return d;
    next.date = d;
  }
  const start = resolveTime(patch.start, '开始时间');
  if (start?.error) return start;
  const end = resolveTime(patch.end, '结束时间');
  if (end?.error) return end;
  const dur = Number(patch.duration_minutes ?? patch.duration);
  if (start != null) {
    const keep = t.end - t.start;
    next.start = start;
    if (end == null && !(dur > 0)) next.end = Math.min(DAY_MIN, start + keep); // 只改开始时间 = 整体平移
  }
  if (end != null) next.end = end;
  else if (Number.isFinite(dur) && dur > 0) next.end = Math.min(DAY_MIN, next.start + Math.round(dur));
  if (patch.category != null) next.category = String(patch.category);
  if (patch.note != null) next.note = String(patch.note);
  if (patch.done != null) next.done = Boolean(patch.done);
  if (next.end <= next.start) return fail('结束时间要晚于开始时间');
  const task = normalizeTask(next);
  if (!task) return fail('改完的任务不完整（标题不能为空）');
  return { tasks: tasks.map((x) => (x.id === t.id ? task : x)), task, before: t };
}

export function removeTask(tasks, ref, opts) {
  const found = findTask(tasks, ref, opts);
  if (found.error) return found;
  return { tasks: tasks.filter((t) => t.id !== found.task.id), task: found.task };
}

/**
 * 批量删除。二选一：
 *   { ids: [...] }                                   按 id / 前缀 / 唯一标题
 *   { date, week?, start, end } 或 { date, whole_day: true }   按时间段：与 [start, end) 有交集的都删
 * dry_run=true 只返回会删哪些。
 */
export function removeBatch(tasks, q = {}, now = new Date()) {
  let picked;
  if (Array.isArray(q.ids) && q.ids.length) {
    picked = [];
    for (const ref of q.ids) {
      const f = findTask(tasks, ref);
      if (f.error) return f;
      if (!picked.includes(f.task)) picked.push(f.task);
    }
  } else {
    const d = resolveDate(q.date ?? 'today', now);
    if (d?.error) return d;
    const dates = q.week ? weekDays(d) : [d];
    let s = 0;
    let e = DAY_MIN;
    if (!q.whole_day) {
      s = resolveTime(q.start, '开始时间');
      e = resolveTime(q.end, '结束时间');
      if (s?.error) return s;
      if (e?.error) return e;
      if (s == null || e == null) return fail('按时间段删除需要 start 和 end（删整天请明确给 whole_day=true）');
      if (e <= s) return fail('结束时间要晚于开始时间');
    }
    picked = tasksInRange(tasks, dates, s, e);
  }
  const ids = new Set(picked.map((t) => t.id));
  const keep = q.dry_run || !ids.size ? tasks : tasks.filter((t) => !ids.has(t.id));
  return { tasks: keep, removed: picked, dryRun: Boolean(q.dry_run) };
}

/**
 * 按参数出报表（CLI、MCP、服务共用）：{ period: week|month|last7|last30, date, from, to }。
 * 返回 { report } 或 { error }；日期看不懂、区间颠倒都走 error，不抛异常。
 */
export function runReport(tasks, { period, date, from, to } = {}, now = new Date()) {
  const base = date ? parseDateText(date, now) : toDateKey(now);
  if (!base) return fail(`看不懂日期「${date}」`);
  let range = reportRange(period in REPORT_PERIODS ? period : 'week', base);
  if (from || to) {
    const a = parseDateText(from ?? to, now);
    const b = parseDateText(to ?? from, now);
    if (!a || !b) return fail('from / to 日期看不懂');
    range = { from: a, to: b };
  }
  try {
    return { report: buildReport(tasks, { from: range.from, to: range.to, now }) };
  } catch (e) {
    return fail(e.message);
  }
}

export function postpone(tasks, date) {
  const r = postponeUnfinished(tasks, date);
  return { tasks: r.tasks, moved: r.moved, to: addDays(date, 1) };
}

/** 查任务：date 一天；或 from..to；或 week（date 所在周） */
export function listTasks(tasks, { date, from, to, week, includeDone = true } = {}, now = new Date()) {
  let lo;
  let hi;
  const base = date ? resolveDate(date, now) : toDateKey(now);
  if (base?.error) return base;
  if (from || to) {
    lo = from ? resolveDate(from, now) : base;
    hi = to ? resolveDate(to, now) : lo;
    if (lo?.error) return lo;
    if (hi?.error) return hi;
  } else if (week) {
    const days = weekDays(base);
    [lo, hi] = [days[0], days[6]];
  } else {
    lo = hi = base;
  }
  const out = tasks
    .filter((t) => t.date >= lo && t.date <= hi && (includeDone || !t.done))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.start - b.start || a.end - b.end));
  return { tasks: out, from: lo, to: hi };
}

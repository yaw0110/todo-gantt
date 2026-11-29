// 纯逻辑：不碰 DOM、不碰存储，浏览器与 node --test 共用。
// 时间一律用「当天第几分钟」表示（0 ~ 1440），日期用本地 'YYYY-MM-DD' 字符串。

export const DAY_MIN = 1440;
export const SNAP = 15;
export const DEFAULT_DURATION = 60;
/** 甘特图横轴默认显示的时段（有更早 / 更晚的任务时自动扩展） */
export const DEFAULT_WINDOW = [9 * 60, 22 * 60];
/** 某天还没有任务时，新任务默认从几点开始 */
export const DEFAULT_START = 9 * 60;
export const PALETTE_SIZE = 8;

const pad = (n) => String(n).padStart(2, '0');
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- 时间 ----------

/** '9' '9:30' '09:30' '0930' '24:00' → 分钟；无法解析返回 null */
export function parseHM(input) {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isInteger(input) && input >= 0 && input <= DAY_MIN ? input : null;
  const s = String(input).trim().replace(/：/g, ':');
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?$/) || s.match(/^(\d{2})(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  if (mi > 59) return null;
  const v = h * 60 + mi;
  return v <= DAY_MIN ? v : null;
}

export function formatHM(min) {
  const v = clamp(Math.round(min), 0, DAY_MIN);
  return `${pad(Math.floor(v / 60))}:${pad(v % 60)}`;
}

export function formatDuration(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h${m}m` : `${h}h`;
}

export const snap = (min, step = SNAP) => Math.round(min / step) * step;
export const snapUp = (min, step = SNAP) => Math.ceil(min / step) * step;
export const minutesOf = (date) => date.getHours() * 60 + date.getMinutes();

/** 平移：保持时长，吸附到 SNAP，不越出当天 */
export function moveRange(start, end, delta) {
  const dur = end - start;
  const s = clamp(snap(start + delta), 0, DAY_MIN - dur);
  return { start: s, end: s + dur };
}

/** 拖左端改开始时间 */
export function resizeStart(start, end, newStart) {
  return { start: clamp(snap(newStart), 0, end - SNAP), end };
}

/** 拖右端改结束时间 */
export function resizeEnd(start, end, newEnd) {
  return { start, end: clamp(snap(newEnd), start + SNAP, DAY_MIN) };
}

/** 空白处拖出一段：两个端点吸附后排序，没拖开就给默认时长 */
export function rangeFromDrag(a, b) {
  let s = snap(Math.min(a, b));
  let e = snap(Math.max(a, b));
  if (Math.abs(b - a) < SNAP || e - s < SNAP) {
    s = clamp(Math.floor(Math.min(a, b) / SNAP) * SNAP, 0, DAY_MIN - DEFAULT_DURATION);
    e = s + DEFAULT_DURATION;
  }
  return { start: clamp(s, 0, DAY_MIN - SNAP), end: clamp(e, SNAP, DAY_MIN) };
}

// ---------- 日期 ----------

export function toDateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  return toDateKey(parseDateKey(key)) === key;
}

export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, n) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return toDateKey(d);
}

/** 周一为一周第一天 */
export function weekStart(key) {
  const d = parseDateKey(key);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toDateKey(d);
}

export function weekDays(key) {
  const s = weekStart(key);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

const WEEKDAY = ['一', '二', '三', '四', '五', '六', '日'];
export const weekdayLabel = (key) => `周${WEEKDAY[(parseDateKey(key).getDay() + 6) % 7]}`;

export function dateLabel(key) {
  const d = parseDateKey(key);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdayLabel(key)}`;
}

// ---------- 任务 ----------

export function uid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 校验并规整一条任务；不合格返回 null（导入数据时用） */
/** 任务是谁建的：app（界面里）/ cli / mcp / api（服务接口）。后三者算 agent */
export const SOURCES = ['app', 'cli', 'mcp', 'api'];
export const isAgentSource = (s) => s !== 'app';

export function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title ?? '').trim();
  if (!title || !isValidDateKey(raw.date)) return null;
  const start = parseHM(raw.start);
  const end = parseHM(raw.end);
  if (start == null || end == null || end <= start) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
    title: title.slice(0, 200),
    date: raw.date,
    start,
    end,
    category: String(raw.category ?? '').trim().slice(0, 30),
    note: String(raw.note ?? '').slice(0, 2000),
    done: Boolean(raw.done),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    source: SOURCES.includes(raw.source) ? raw.source : 'app',
  };
}

const byTime = (a, b) => a.start - b.start || a.end - b.end || a.title.localeCompare(b.title);

export function tasksOn(tasks, date) {
  return tasks.filter((t) => t.date === date).sort(byTime);
}

/** 'done' | 'active' | 'upcoming' | 'overdue' */
export function taskStatus(task, now = new Date()) {
  if (task.done) return 'done';
  const today = toDateKey(now);
  if (task.date < today) return 'overdue';
  if (task.date > today) return 'upcoming';
  const m = minutesOf(now);
  if (m >= task.end) return 'overdue';
  if (m >= task.start) return 'active';
  return 'upcoming';
}

export const STATUS_LABEL = { done: '已完成', active: '进行中', upcoming: '未开始', overdue: '已过时' };

/** 重叠的任务分到不同泳道；返回 { lanes: Map(id→lane), count } */
export function assignLanes(items) {
  const sorted = [...items].sort(byTime);
  const laneEnds = [];
  const lanes = new Map();
  for (const it of sorted) {
    let i = laneEnds.findIndex((e) => e <= it.start);
    if (i < 0) {
      i = laneEnds.length;
      laneEnds.push(it.end);
    } else {
      laneEnds[i] = it.end;
    }
    lanes.set(it.id, i);
  }
  return { lanes, count: Math.max(1, laneEnds.length) };
}

/** 落在 dates 这些天、与 [start, end) 有交集的任务（框选批量操作用） */
export function tasksInRange(tasks, dates, start, end) {
  const days = new Set(dates);
  return tasks.filter((t) => days.has(t.date) && t.start < end && t.end > start).sort(byTime);
}

/** 同一天内时间重叠的任务 id */
export function findConflicts(tasks) {
  const out = new Set();
  const sorted = [...tasks].sort(byTime);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j++) {
      if (sorted[j].date === sorted[i].date) {
        out.add(sorted[i].id);
        out.add(sorted[j].id);
      }
    }
  }
  return out;
}

export function summarize(tasks) {
  let done = 0;
  let plannedMin = 0;
  let doneMin = 0;
  for (const t of tasks) {
    plannedMin += t.end - t.start;
    if (t.done) {
      done++;
      doneMin += t.end - t.start;
    }
  }
  return { total: tasks.length, done, plannedMin, doneMin };
}

/** 甘特图横轴窗口：至少覆盖 base，再扩到能装下所有任务，取整点 */
export function viewWindow(tasks, base = DEFAULT_WINDOW) {
  let lo = base[0];
  let hi = base[1];
  for (const t of tasks) {
    lo = Math.min(lo, t.start);
    hi = Math.max(hi, t.end);
  }
  return [Math.floor(lo / 60) * 60, Math.min(DAY_MIN, Math.ceil(hi / 60) * 60)];
}

/** 新任务默认从哪开始：当天已有任务之后；今天则不早于现在 */
export function suggestStart(dayTasks, date, now = new Date()) {
  let s = dayTasks.length ? Math.max(...dayTasks.map((t) => t.end)) : DEFAULT_START;
  if (date === toDateKey(now)) s = Math.max(dayTasks.length ? s : 0, snapUp(minutesOf(now)));
  return clamp(s, 0, DAY_MIN - DEFAULT_DURATION);
}

/** 把 date 当天没完成的任务挪到第二天，时间段不变 */
export function postponeUnfinished(tasks, date) {
  const next = addDays(date, 1);
  let moved = 0;
  const out = tasks.map((t) => {
    if (t.date !== date || t.done) return t;
    moved++;
    return { ...t, date: next };
  });
  return { tasks: out, moved };
}

/** 常用分类固定配色，互相区分得开；其它分类按名字散到 5～7 号；0 号留给未分类 */
const FIXED_COLOR = { 工作: 1, 学习: 2, 运动: 3, 生活: 4 };
export function colorIndex(category) {
  if (!category) return 0;
  if (FIXED_COLOR[category]) return FIXED_COLOR[category];
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return 5 + (h % (PALETTE_SIZE - 5));
}

export const PALETTES = { morandi: '莫兰迪', fresh: '清新', vivid: '鲜明' };

// ---------- 存档 ----------

const STATE_VERSION = 1;
export const DEFAULT_SETTINGS = { view: 'day', theme: 'system', fullDay: false, palette: 'morandi' };

/** 读存档 / 导入文件：接受 { version, tasks, settings } 或直接一个任务数组 */
export function parseState(text) {
  let raw;
  try {
    raw = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return { error: '不是有效的 JSON' };
  }
  const list = Array.isArray(raw) ? raw : raw?.tasks;
  if (!Array.isArray(list)) return { error: '找不到 tasks 列表' };
  const tasks = [];
  let skipped = 0;
  const seen = new Set();
  for (const r of list) {
    const t = normalizeTask(r);
    if (!t || seen.has(t.id)) {
      skipped++;
      continue;
    }
    seen.add(t.id);
    tasks.push(t);
  }
  const s = Array.isArray(raw) ? {} : raw.settings ?? {};
  const settings = {
    view: ['week', 'report'].includes(s.view) ? s.view : 'day',
    theme: ['light', 'dark'].includes(s.theme) ? s.theme : 'system',
    fullDay: Boolean(s.fullDay),
    palette: Object.hasOwn(PALETTES, s.palette) ? s.palette : 'morandi',
  };
  return { tasks, settings, skipped };
}

export function serializeState(state) {
  return JSON.stringify({ version: STATE_VERSION, tasks: state.tasks, settings: state.settings }, null, 2);
}

const TASK_FIELDS = ['title', 'date', 'start', 'end', 'category', 'note', 'done'];
const sameTask = (a, b) => TASK_FIELDS.every((k) => a[k] === b[k]);

/**
 * 三方合并（App 与 CLI / agent 同时改了数据时用）：
 * base 是双方共同的起点，ours 是 App 里的现状，theirs 是文件里的现状。
 * 只有一方改的取改的一方；双方都改了同一个任务时以 App（用户正在操作）为准；
 * 一方删除、另一方没动就删除；一方删除、另一方改过就保留改过的。
 */
export function mergeThreeWay(base, ours, theirs) {
  const B = new Map(base.map((t) => [t.id, t]));
  const O = new Map(ours.map((t) => [t.id, t]));
  const T = new Map(theirs.map((t) => [t.id, t]));
  const ids = [...new Set([...theirs.map((t) => t.id), ...ours.map((t) => t.id)])];
  const out = [];
  for (const id of ids) {
    const b = B.get(id);
    const o = O.get(id);
    const t = T.get(id);
    if (o && t) out.push(b && sameTask(o, b) ? t : o);
    else if (o) {
      if (!(b && sameTask(o, b))) out.push(o); // 我方新增，或我方改过而对方删了
    } else if (t) {
      if (!(b && sameTask(t, b))) out.push(t); // 对方新增，或对方改过而我方删了
    }
  }
  return out;
}

/** 两份任务列表内容是否一致（不看顺序） */
export function sameTaskList(a, b) {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((t) => [t.id, t]));
  return b.every((t) => m.has(t.id) && sameTask(m.get(t.id), t));
}

/** 导入合并：同 id 以导入的为准 */
export function mergeTasks(current, incoming) {
  const map = new Map(current.map((t) => [t.id, t]));
  for (const t of incoming) map.set(t.id, t);
  return [...map.values()];
}

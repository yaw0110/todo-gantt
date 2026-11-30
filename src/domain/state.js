// 存档：设置、读 / 写存档文本、导入合并、三方合并。纯逻辑，依赖 task。
import { normalizeTask } from './task.js';

export const PALETTES = { morandi: '莫兰迪', fresh: '清新', vivid: '鲜明' };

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

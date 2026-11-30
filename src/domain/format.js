// 展示：把任务格式化成给人 / agent 读的文字和 JSON（CLI、MCP、服务共用）。纯逻辑，依赖 time / dates / task。
import { formatDuration, formatHM } from './time.js';
import { dateLabel } from './dates.js';
import { STATUS_LABEL, taskStatus } from './task.js';

const shortId = (t) => t.id.slice(0, 8);

export function formatTask(t, now = new Date()) {
  const status = STATUS_LABEL[taskStatus(t, now)];
  return `${shortId(t)}  ${dateLabel(t.date)}  ${formatHM(t.start)}–${formatHM(t.end)}（${formatDuration(t.end - t.start)}）  ${t.title}`
    + `${t.category ? ` #${t.category}` : ''}  [${status}]${t.note ? `\n          备注：${t.note}` : ''}`;
}

/** 给 agent 的结构化结果 */
export function taskJSON(t, now = new Date()) {
  return {
    id: t.id, title: t.title, date: t.date, start: formatHM(t.start), end: formatHM(t.end),
    duration_minutes: t.end - t.start, category: t.category, note: t.note, done: t.done, status: taskStatus(t, now),
  };
}

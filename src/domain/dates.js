// 日期：本地 'YYYY-MM-DD' 字符串的换算（加减天、周起点、中文标签）。纯逻辑，只依赖 time。
import { pad } from './time.js';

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

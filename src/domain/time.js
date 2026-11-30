// 时间：一律用「当天第几分钟」表示（0 ~ 1440）。解析 / 格式化、吸附，以及甘特条拖动时的区间计算。
// 纯逻辑，不依赖任何其它模块。

export const DAY_MIN = 1440;
export const SNAP = 15;
export const DEFAULT_DURATION = 60;
export const pad = (n) => String(n).padStart(2, '0');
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

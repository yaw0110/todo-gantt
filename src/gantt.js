// 甘特图渲染：只产出 DOM，交互（拖拽、点击）由 app.js 在容器上统一委托。
import { h } from './dom.js';
import {
  STATUS_LABEL, assignLanes, colorIndex, dateLabel, formatDuration, formatHM,
  minutesOf, parseDateKey, summarize, taskStatus, toDateKey, weekdayLabel,
} from './core.js';

const pctOf = ([lo, hi]) => (m) => ((m - lo) / (hi - lo)) * 100;

export function barGeometry(win, start, end) {
  const pct = pctOf(win);
  return { left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` };
}

export const barText = (t) => `${formatHM(t.start)}–${formatHM(t.end)}  ${t.title}`;
export const captionText = (t) => `${t.title} · ${formatHM(t.start)}–${formatHM(t.end)}`;

/** 日视图里标题写在条外：默认在条右侧，靠右边缘时翻到左侧 */
export function captionGeometry(win, start, end) {
  const pct = pctOf(win);
  const flip = pct(end) > 72;
  return flip
    ? { flip, style: { left: '', right: `calc(${100 - pct(start)}% + 8px)` } }
    : { flip, style: { left: `calc(${pct(end)}% + 8px)`, right: '' } };
}

function axis(win) {
  const [lo, hi] = win;
  const pct = pctOf(win);
  const ticks = [];
  for (let m = lo; m <= hi; m += 60) {
    const edge = m === lo ? 'first' : m === hi ? 'last' : '';
    if (!edge) ticks.push(h('span', { class: 'tick', style: { left: `${pct(m)}%` } }, formatHM(m)));
  }
  return h('div', { class: 'g-axis' }, ticks);
}

function track(date, win, extraClass, children, style) {
  return h('div', {
    class: `g-track ${extraClass ?? ''}`,
    dataset: { date, lo: win[0], hi: win[1] },
    style: { '--hours': (win[1] - win[0]) / 60, ...style },
  }, children);
}

function bar(t, win, now, conflicts, extra = {}, text = barText(t)) {
  const status = taskStatus(t, now);
  const tip = `${t.title}\n${formatHM(t.start)}–${formatHM(t.end)}（${formatDuration(t.end - t.start)}）· ${STATUS_LABEL[status]}`
    + (t.category ? ` · ${t.category}` : '') + (conflicts.has(t.id) ? '\n⚠ 与其它任务时间重叠' : '') + (t.note ? `\n${t.note}` : '');
  return h('div', {
    class: `g-bar c${colorIndex(t.category)} s-${status}${conflicts.has(t.id) ? ' conflict' : ''}`,
    dataset: { id: t.id },
    title: tip,
    style: { ...barGeometry(win, t.start, t.end), ...extra },
  },
  h('span', { class: 'h-l', 'aria-hidden': 'true' }),
  h('span', { class: 'bar-text' }, t.done ? '✓ ' : '', text),
  h('span', { class: 'h-r', 'aria-hidden': 'true' }));
}

function caption(t, win) {
  const g = captionGeometry(win, t.start, t.end);
  return h('span', { class: `g-cap${g.flip ? ' flip' : ''}`, style: g.style }, captionText(t));
}

function nowLine(win, now, label = true) {
  const m = minutesOf(now);
  if (m < win[0] || m > win[1]) return null;
  return h('div', { class: 'g-now', style: { '--p': (m - win[0]) / (win[1] - win[0]) } },
    label ? h('span', {}, formatHM(m)) : null);
}

/** 日视图：每个任务一行，最后一行留空用来拖出新任务 */
export function renderDay({ date, tasks, win, now, conflicts }) {
  const isToday = date === toDateKey(now);
  const rows = tasks.map((t) => {
    const status = taskStatus(t, now);
    return h('div', { class: `g-row${t.done ? ' is-done' : ''}`, dataset: { id: t.id } },
      h('div', { class: 'g-label' },
        h('span', { class: `dot s-${status}`, title: STATUS_LABEL[status] }),
        h('span', { class: 'g-label-text' },
          h('b', {}, t.title),
          h('small', {}, `${formatHM(t.start)}–${formatHM(t.end)}`))),
      track(date, win, '', [bar(t, win, now, conflicts, {}, ''), caption(t, win)]));
  });
  rows.push(h('div', { class: 'g-row g-new' },
    h('div', { class: 'g-label muted' }, '＋ 在右侧空白处拖动新建'),
    track(date, win, 'g-track-new', [])));

  return h('div', { class: 'gantt day', style: { '--hours': (win[1] - win[0]) / 60 } },
    h('div', { class: 'g-row g-head' }, h('div', { class: 'g-label' }, dateLabel(date)), axis(win)),
    h('div', { class: 'g-body' }, rows, isToday ? nowLine(win, now) : null));
}

/** 周视图：每天一行，当天重叠的任务分泳道 */
export function renderWeek({ days, tasksByDay, win, now, selected, conflicts }) {
  const today = toDateKey(now);
  const rows = days.map((d) => {
    const ts = tasksByDay.get(d) ?? [];
    const { lanes, count } = assignLanes(ts);
    const sum = summarize(ts);
    const dd = parseDateKey(d);
    return h('div', { class: `g-row${d === today ? ' is-today' : ''}${d === selected ? ' is-selected' : ''}` },
      h('button', { type: 'button', class: 'g-label g-day', dataset: { pick: d }, title: '查看这一天' },
        h('span', { class: 'g-label-text' },
          h('b', {}, `${weekdayLabel(d)} ${dd.getMonth() + 1}/${dd.getDate()}`),
          h('small', {}, ts.length ? `${sum.done}/${sum.total} 完成 · ${formatDuration(sum.plannedMin)}` : '无安排'))),
      track(d, win, 'g-track-week',
        [...ts.map((t) => bar(t, win, now, conflicts, { '--lane': lanes.get(t.id) }, t.title)), d === today ? nowLine(win, now, false) : null],
        { '--lanes': count }));
  });
  return h('div', { class: 'gantt week', style: { '--hours': (win[1] - win[0]) / 60 } },
    h('div', { class: 'g-row g-head' }, h('div', { class: 'g-label' }, '本周'), axis(win)),
    h('div', { class: 'g-body' }, rows));
}


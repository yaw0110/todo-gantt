// 甘特图渲染：只产出 DOM，交互（拖拽、点击）由 app.js 在容器上统一委托。
// 日视图左列就是待办清单（点一下切换完成、✎ 编辑），右侧时间轴与之逐行对齐。
import { h } from './dom.js';
import {
  STATUS_LABEL, assignLanes, colorIndex, formatDuration, formatHM,
  minutesOf, parseDateKey, summarize, taskStatus, toDateKey, weekdayLabel,
} from './core.js';

const pctOf = ([lo, hi]) => (m) => ((m - lo) / (hi - lo)) * 100;

export function barGeometry(win, start, end) {
  const pct = pctOf(win);
  return { left: `${pct(start)}%`, width: `${pct(end) - pct(start)}%` };
}

const range = (t) => `${formatHM(t.start)}–${formatHM(t.end)}`;
export const captionText = (t) => t.title;

/** 条太窄放不下字时，标题写在条外：默认在右侧，靠右边缘时翻到左侧 */
export function captionGeometry(win, start, end) {
  const pct = pctOf(win);
  const flip = pct(end) > 75;
  return flip
    ? { flip, style: { left: '', right: `calc(${100 - pct(start)}% + 8px)` } }
    : { flip, style: { left: `calc(${pct(end)}% + 8px)`, right: '' } };
}

/** 条内文字：标题 + 时间（周视图只放标题） */
export function fillBarText(el, t, withTime) {
  const parts = [h('b', {}, t.title)];
  if (withTime) parts.push(h('small', {}, range(t)));
  el.replaceChildren(...parts);
}

function axis(win, now, showNow) {
  const [lo, hi] = win;
  const pct = pctOf(win);
  const ticks = [];
  const n = minutesOf(now);
  const nowShown = showNow && n >= lo && n <= hi;
  for (let m = lo + 60; m < hi; m += 60) {
    if (nowShown && Math.abs(m - n) < 35) continue; // 让位给「现在」的时间标签
    ticks.push(h('span', { class: 'tick', style: { left: `${pct(m)}%` } }, String(m / 60)));
  }
  if (nowShown) ticks.push(h('span', { class: 'now-pill', style: { left: `${pct(n)}%` } }, formatHM(n)));
  return h('div', { class: 'g-axis', dataset: { lo, hi }, title: '按住拖动可框选时段：批量删除或标为完成' }, ticks);
}

function track(date, win, extraClass, children, style) {
  return h('div', {
    class: `g-track ${extraClass ?? ''}`,
    dataset: { date, lo: win[0], hi: win[1] },
    style: { '--hours': (win[1] - win[0]) / 60, ...style },
  }, children);
}

function bar(t, win, now, conflicts, { extra = {}, withTime }) {
  const status = taskStatus(t, now);
  const tip = `${t.title}\n${range(t)}（${formatDuration(t.end - t.start)}）· ${STATUS_LABEL[status]}`
    + (t.category ? ` · ${t.category}` : '') + (conflicts.has(t.id) ? '\n与其它任务时间重叠' : '') + (t.note ? `\n${t.note}` : '');
  const text = h('span', { class: 'bar-text' });
  fillBarText(text, t, withTime);
  return h('div', {
    class: `g-bar c${colorIndex(t.category)} s-${status}`,
    dataset: { id: t.id },
    title: tip,
    style: { ...barGeometry(win, t.start, t.end), ...extra },
  },
  h('span', { class: 'h-l', 'aria-hidden': 'true' }),
  text,
  h('span', { class: 'h-r', 'aria-hidden': 'true' }));
}

function caption(t, win) {
  const g = captionGeometry(win, t.start, t.end);
  return h('span', { class: `g-cap${g.flip ? ' flip' : ''}`, style: g.style }, captionText(t));
}

function nowLine(win, now) {
  const m = minutesOf(now);
  if (m < win[0] || m > win[1]) return null;
  return h('div', { class: 'g-now', style: { '--p': (m - win[0]) / (win[1] - win[0]) } });
}

/** 左列的一行待办 */
function todoLabel(t, now, conflicts) {
  const status = taskStatus(t, now);
  const meta = [
    h('span', { class: `when s-${status}` }, `${range(t)}`),
    status === 'active' ? h('span', { class: 'live' }, '进行中') : null,
    status === 'overdue' ? h('span', { class: 'late' }, '已过时') : null,
    conflicts.has(t.id) ? h('span', { class: 'clash', title: '与其它任务时间重叠' }, '重叠') : null,
  ];
  return h('div', {
    class: 'g-label todo',
    dataset: { toggle: t.id },
    title: t.done ? '单击标为未完成' : '单击标为已完成',
  },
  h('span', { class: `ck${t.done ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': t.title }),
  h('span', { class: 'g-label-text' },
    h('b', {}, t.title),
    h('small', {}, meta)),
  h('i', { class: `cat c${colorIndex(t.category)}`, title: t.category || '未分类' }),
  h('button', { type: 'button', class: 'g-edit', dataset: { edit: t.id }, title: '编辑', 'aria-label': `编辑：${t.title}` }, '✎'));
}

function summaryHead(tasks) {
  const s = summarize(tasks);
  const pct = s.total ? (s.done / s.total) * 100 : 0;
  return h('div', { class: 'g-label g-sum' },
    h('span', {}, s.total ? `${s.done} / ${s.total} 完成` : '待办'),
    s.total ? h('small', {}, `共 ${formatDuration(s.plannedMin)}`) : null,
    h('i', { class: 'progress', style: { '--pct': `${pct}%` } }));
}

/** 日视图：每个任务一行，最后一行留空用来拖出新任务 */
export function renderDay({ date, tasks, win, now, conflicts }) {
  const isToday = date === toDateKey(now);
  const rows = tasks.map((t) => h('div', { class: `g-row${t.done ? ' is-done' : ''}`, dataset: { id: t.id } },
    todoLabel(t, now, conflicts),
    track(date, win, '', [bar(t, win, now, conflicts, { withTime: true }), caption(t, win)])));
  rows.push(h('div', { class: 'g-row g-new' },
    h('div', { class: 'g-label muted' }, tasks.length ? '在右侧拖出时间段新建' : '还没有安排 · 在上方输入一句话，或在右侧拖出时间段'),
    track(date, win, 'g-track-new', [])));

  return h('div', { class: 'gantt day', style: { '--hours': (win[1] - win[0]) / 60 } },
    h('div', { class: 'g-row g-head' }, summaryHead(tasks), axis(win, now, isToday)),
    h('div', { class: 'g-body' }, rows, isToday ? nowLine(win, now) : null));
}

/** 周视图：每天一行，当天重叠的任务分泳道；点左侧日期进入那天的日视图 */
export function renderWeek({ days, tasksByDay, win, now, selected, conflicts }) {
  const today = toDateKey(now);
  const all = [...tasksByDay.values()].flat();
  const rows = days.map((d) => {
    const ts = tasksByDay.get(d) ?? [];
    const { lanes, count } = assignLanes(ts);
    const sum = summarize(ts);
    const dd = parseDateKey(d);
    return h('div', { class: `g-row${d === today ? ' is-today' : ''}${d === selected ? ' is-selected' : ''}` },
      h('button', { type: 'button', class: 'g-label g-day', dataset: { pick: d }, title: '查看这一天' },
        h('span', { class: 'g-label-text' },
          h('b', {}, `${weekdayLabel(d)}  ${dd.getMonth() + 1}/${dd.getDate()}`),
          h('small', {}, ts.length ? `${sum.done}/${sum.total} 完成 · ${formatDuration(sum.plannedMin)}` : '无安排'))),
      track(d, win, 'g-track-week',
        [...ts.map((t) => bar(t, win, now, conflicts, { extra: { '--lane': lanes.get(t.id) }, withTime: false })),
          d === today ? nowLine(win, now) : null],
        { '--lanes': count }));
  });
  return h('div', { class: 'gantt week', style: { '--hours': (win[1] - win[0]) / 60 } },
    h('div', { class: 'g-row g-head' }, summaryHead(all), axis(win, now, days.includes(today))),
    h('div', { class: 'g-body' }, rows));
}

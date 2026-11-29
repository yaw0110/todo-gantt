// 右侧甘特图：渲染、拖动（平移 / 改两端 / 空白处拖出新建 / 时间刻度框选）、与清单互相高亮
import { $, h } from '../dom.js';
import { renderDay, renderWeek, barGeometry, captionGeometry, captionText, fillBarText } from '../gantt.js';
import { renderReport } from './report.js';
import {
  DAY_MIN, colorIndex, findConflicts, formatHM, minutesOf, moveRange, rangeFromDrag, resizeEnd, resizeStart,
  tasksOn, toDateKey, viewWindow, weekDays,
} from '../core.js';

const BAR_MIN_TEXT_PX = 44; // 比这还窄的条不放字，标题写到条外
const DRAG_THRESHOLD_PX = 4; // 移动不到这么多算点击

export function setupChart(app, selection) {
  const chart = $('chart');
  let drag = null;
  let lastPlace = '';

  /** 横轴窗口：默认 9–22 点，扩到能装下所有任务；看今天时总把「现在」框进去，红线始终可见 */
  function windowFor(tasks, includesToday, now) {
    if (app.store.state.settings.fullDay) return [0, DAY_MIN];
    const n = minutesOf(now);
    return viewWindow(includesToday ? [...tasks, { start: n, end: Math.min(DAY_MIN, n + 1) }] : tasks);
  }

  /** 图例：当前视图里出现的分类各是什么颜色 */
  function legend(tasks) {
    const cats = [...new Set(tasks.map((t) => t.category))].sort((a, b) => colorIndex(a) - colorIndex(b) || a.localeCompare(b));
    return h('div', { class: 'legend' },
      cats.some(Boolean) ? cats.map((c) => h('span', { class: `lg c${colorIndex(c)}` }, h('i'), c || '未分类')) : null,
      h('span', { class: 'chart-hint' }, '在时间刻度上拖动框选时段，回车删除'));
  }

  /** 条里放不下「标题 + 时间」就只放标题；标题也放不下，就把文字写到条外 */
  function markNarrow() {
    const overflows = (bar) => {
      const box = bar.querySelector('.bar-text');
      const b = box?.querySelector('b');
      return !box || box.scrollWidth > box.clientWidth + 1 || (b && b.scrollWidth > b.clientWidth + 1);
    };
    document.querySelectorAll('.gantt.day .g-bar:not(.ghost)').forEach((bar) => {
      bar.classList.remove('narrow', 'no-time');
      if (!overflows(bar)) return;
      bar.classList.add('no-time');
      if (overflows(bar) || bar.clientWidth < BAR_MIN_TEXT_PX) bar.classList.add('narrow');
    });
  }

  /** 换了日期 / 视图时，把「现在」或第一个任务滚到视野里 */
  function scrollToFocus(showNow, dayTasks, now) {
    requestAnimationFrame(() => {
      const wrap = document.querySelector('.chart-wrap');
      const tr = document.querySelector('.gantt .g-track');
      if (!wrap || !tr || wrap.scrollWidth <= wrap.clientWidth) return;
      const lo = Number(tr.dataset.lo);
      const hi = Number(tr.dataset.hi);
      const n = minutesOf(now);
      const focus = showNow && n >= lo && n <= hi ? n : dayTasks[0]?.start ?? lo;
      const label = document.querySelector('.gantt .g-label').offsetWidth;
      const x = ((focus - lo) / (hi - lo)) * tr.offsetWidth;
      wrap.scrollLeft = Math.max(0, x - (wrap.clientWidth - label) * 0.25);
    });
  }

  function render(now) {
    const { tasks, settings } = app.store.state;
    if (settings.view === 'report') {
      renderReport(app, now);
      lastPlace = 'report';
      selection.reset();
      selection.draw();
      return;
    }
    const today = toDateKey(now);
    const dayTasks = tasksOn(tasks, app.selected);
    const isWeek = settings.view === 'week';
    if (isWeek) {
      const days = weekDays(app.selected);
      const tasksByDay = new Map(days.map((d) => [d, tasksOn(tasks, d)]));
      const weekTasks = [...tasksByDay.values()].flat();
      const win = windowFor(weekTasks, days.includes(today), now);
      chart.replaceChildren(renderWeek({ days, tasksByDay, win, now, selected: app.selected, conflicts: findConflicts(weekTasks) }), legend(weekTasks));
    } else {
      const win = windowFor(dayTasks, app.selected === today, now);
      chart.replaceChildren(renderDay({ date: app.selected, tasks: dayTasks, win, now, conflicts: findConflicts(dayTasks) }), legend(dayTasks));
    }
    markNarrow();

    const place = `${settings.view}|${app.selected}|${settings.fullDay}`;
    if (place !== lastPlace) {
      lastPlace = place;
      selection.reset();
      scrollToFocus(isWeek ? weekDays(app.selected).includes(today) : app.selected === today, dayTasks, now);
    }
    selection.draw();
  }

  // ---------- 点击：✎ / 切换完成 / 周视图进入某天 ----------
  chart.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    if (toggle) {
      app.toggleDone(toggle.dataset.toggle);
      return;
    }
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      app.selected = pick.dataset.pick;
      app.store.setSettings({ view: 'day' });
    }
  });

  // ---------- 拖动 ----------
  chart.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    // 让焦点离开输入框，否则之后的 ⌘Z 会被当成输入框里的撤销
    if (e.target.closest('.g-axis, .g-track') && document.activeElement?.matches('input, textarea')) document.activeElement.blur();
    const ax = e.target.closest('.g-axis');
    if (ax) {
      drag = { kind: 'select', x0: e.clientX, moved: false, sel: selection.begin(ax, e.clientX) };
    } else {
      const tr = e.target.closest('.g-track');
      if (!tr) return;
      const rect = tr.getBoundingClientRect();
      const win = [Number(tr.dataset.lo), Number(tr.dataset.hi)];
      const ppm = rect.width / (win[1] - win[0]);
      const minuteAt = (x) => win[0] + (x - rect.left) / ppm;
      const barEl = e.target.closest('.g-bar');
      if (barEl) {
        const t = app.store.state.tasks.find((x) => x.id === barEl.dataset.id);
        if (!t) return;
        const cl = e.target.classList;
        const mode = cl.contains('h-l') ? 'start' : cl.contains('h-r') ? 'end' : 'move';
        drag = { kind: 'bar', task: t, mode, x0: e.clientX, ppm, win, el: barEl, moved: false, cur: { start: t.start, end: t.end } };
        barEl.classList.add('dragging');
      } else {
        const ghost = h('div', { class: 'g-bar ghost', style: { '--lane': 0 } }, h('span', { class: 'bar-text' }));
        drag = { kind: 'new', date: tr.dataset.date, x0: e.clientX, minuteAt, win, a: minuteAt(e.clientX), ghost, track: tr, moved: false };
      }
    }
    chart.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  chart.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;
    if (drag.kind === 'select') {
      drag.sel.move(e.clientX);
    } else if (drag.kind === 'bar') {
      const { start, end } = drag.task;
      const delta = dx / drag.ppm;
      drag.cur = drag.mode === 'move' ? moveRange(start, end, delta)
        : drag.mode === 'start' ? resizeStart(start, end, start + delta)
          : resizeEnd(start, end, end + delta);
      Object.assign(drag.el.style, barGeometry(drag.win, drag.cur.start, drag.cur.end));
      const moved = { ...drag.task, ...drag.cur };
      fillBarText(drag.el.querySelector('.bar-text'), moved, Boolean(drag.el.closest('.gantt.day')));
      const cap = drag.el.parentElement.querySelector('.g-cap');
      if (cap) {
        const g = captionGeometry(drag.win, moved.start, moved.end);
        Object.assign(cap.style, g.style);
        cap.classList.toggle('flip', g.flip);
        cap.textContent = captionText(moved);
      }
      markNarrow();
    } else {
      const r = rangeFromDrag(drag.a, drag.minuteAt(e.clientX));
      drag.cur = r;
      if (!drag.ghost.isConnected) drag.track.append(drag.ghost);
      Object.assign(drag.ghost.style, barGeometry(drag.win, r.start, r.end));
      drag.ghost.querySelector('.bar-text').textContent = `${formatHM(r.start)}–${formatHM(r.end)}`;
    }
  });

  function endDrag(e, cancelled) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (chart.hasPointerCapture?.(e.pointerId)) chart.releasePointerCapture(e.pointerId);
    d.el?.classList.remove('dragging');
    d.ghost?.remove();
    if (d.kind === 'select') {
      d.sel.end(!cancelled && d.moved);
      return;
    }
    if (cancelled) {
      app.render();
      return;
    }
    if (d.kind === 'bar') {
      if (!d.moved) app.openEditor(d.task);
      else if (d.cur.start !== d.task.start || d.cur.end !== d.task.end) app.store.update(d.task.id, d.cur);
      else app.render();
    } else {
      app.openEditor(null, { date: d.date, ...(d.moved ? d.cur : rangeFromDrag(d.a, d.a)) });
    }
  }
  chart.addEventListener('pointerup', (e) => endDrag(e, false));
  chart.addEventListener('pointercancel', (e) => endDrag(e, true));

  // ---------- 清单与甘特图互相高亮 ----------
  const highlight = (id, on) => document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach((el) => el.classList.toggle('hl', on));
  for (const root of [chart, $('list')]) {
    root.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-id]'); if (el && !drag) highlight(el.dataset.id, true); });
    root.addEventListener('pointerout', (e) => { const el = e.target.closest('[data-id]'); if (el) highlight(el.dataset.id, false); });
  }

  if ('ResizeObserver' in window) new ResizeObserver(() => { if (!drag) markNarrow(); }).observe(chart);

  return {
    render,
    get dragging() {
      return Boolean(drag);
    },
  };
}

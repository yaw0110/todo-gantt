// 时间刻度上的框选：拖出一个时段 → 高亮落在里面的任务 → 回车 / Delete 删除，或「标为完成」
import { $, h, markTask } from '../dom.js';
import { SNAP, clamp, formatHM, snap } from '../../domain/time.js';
import { dateLabel, weekDays } from '../../domain/dates.js';
import { tasksInRange } from '../../domain/task.js';

export function setupSelection(app) {
  let selection = null; // { dates, start, end }

  const dates = () => (app.store.state.settings.view === 'week' ? weekDays(app.selected) : [app.selected]);
  const picked = (sel = selection) => (sel ? tasksInRange(app.store.state.tasks, sel.dates, sel.start, sel.end) : []);

  /** 画选区；live 是拖动中的临时选区（不弹操作条） */
  function draw(live) {
    document.querySelectorAll('.g-sel, .g-axis-sel').forEach((el) => el.remove());
    document.querySelectorAll('.picked').forEach((el) => el.classList.remove('picked'));
    const sel = live ?? selection;
    const bar = $('selBar');
    const axis = document.querySelector('.gantt .g-axis');
    const body = document.querySelector('.gantt .g-body');
    if (!sel || !axis || !body) {
      bar.hidden = true;
      return;
    }
    const lo = Number(axis.dataset.lo);
    const hi = Number(axis.dataset.hi);
    const p = (m) => (clamp(m, lo, hi) - lo) / (hi - lo);
    const style = { '--p1': p(sel.start), '--p2': p(sel.end) };
    const tasks = picked(sel);
    const range = `${formatHM(sel.start)}–${formatHM(sel.end)}`;
    body.append(h('div', { class: 'g-sel', style }));
    axis.append(h('div', { class: 'g-axis-sel', style }, h('span', {}, `${range} · ${tasks.length} 项`)));
    tasks.forEach((t) => markTask(t.id, 'picked'));
    if (live) {
      bar.hidden = true;
      return;
    }
    const where = sel.dates.length > 1 ? '本周每天' : dateLabel(sel.dates[0]);
    $('selInfo').textContent = tasks.length ? `已选 ${where} ${range} 的 ${tasks.length} 项` : `${where} ${range} 没有任务`;
    $('selDelete').disabled = !tasks.length;
    $('selDone').disabled = !tasks.some((t) => !t.done);
    bar.hidden = false;
  }

  function clear() {
    selection = null;
    draw();
  }

  function remove() {
    const ids = new Set(picked().map((t) => t.id));
    if (!ids.size) return;
    selection = null;
    app.store.commit((ts) => ts.filter((t) => !ids.has(t.id)));
    app.toast(`已删除 ${ids.size} 项`, '撤销', () => app.store.undo());
  }

  function markDone() {
    const ids = new Set(picked().filter((t) => !t.done).map((t) => t.id));
    if (!ids.size) return;
    selection = null;
    app.store.commit((ts) => ts.map((t) => (ids.has(t.id) ? { ...t, done: true } : t)));
    app.toast(`已把 ${ids.size} 项标为完成`, '撤销', () => app.store.undo());
  }

  /** 在时间刻度上按下：返回这次拖动的 move / end */
  function begin(axisEl, clientX) {
    const rect = axisEl.getBoundingClientRect();
    const lo = Number(axisEl.dataset.lo);
    const hi = Number(axisEl.dataset.hi);
    const minuteAt = (x) => clamp(lo + ((x - rect.left) / rect.width) * (hi - lo), lo, hi);
    const a = minuteAt(clientX);
    const days = dates();
    let cur = null;
    selection = null;
    draw();
    return {
      move(x) {
        const b = minuteAt(x);
        cur = { dates: days, start: snap(Math.min(a, b)), end: snap(Math.max(a, b)) };
        draw(cur);
      },
      end(commit) {
        selection = commit && cur && cur.end - cur.start >= SNAP ? cur : null;
        draw();
      },
    };
  }

  $('selDelete').addEventListener('click', remove);
  $('selDone').addEventListener('click', markDone);
  $('selCancel').addEventListener('click', clear);

  return {
    begin,
    draw,
    clear,
    remove,
    reset() {
      selection = null;
    },
    get active() {
      return Boolean(selection);
    },
  };
}

import { h } from './dom.js';
import { createStore } from './store.js';
import { parseQuickAdd } from './nlp.js';
import { calendarOpen, closeCalendar, toggleCalendar } from './calendar.js';
import { renderDay, renderWeek, barGeometry, captionGeometry, captionText, fillBarText } from './gantt.js';
import {
  DAY_MIN, SNAP, STATUS_LABEL, addDays, clamp, colorIndex, dateLabel, snap, tasksInRange, findConflicts, formatDuration, formatHM, isValidDateKey,
  mergeTasks, minutesOf, moveRange, normalizeTask, parseHM, parseState, postponeUnfinished,
  rangeFromDrag, resizeEnd, resizeStart, serializeState, suggestStart, summarize, taskStatus, tasksOn, toDateKey,
  uid, viewWindow, weekDays,
} from './core.js';

const $ = (id) => document.getElementById(id);

// ---------- 宿主：Mac App 里数据走原生桥写文件，浏览器里用 localStorage ----------

const native = window.__TODO_GANTT_NATIVE__ && window.webkit?.messageHandlers?.store ? window.__TODO_GANTT_NATIVE__ : null;
const post = (name, body) => window.webkit?.messageHandlers?.[name]?.postMessage(body);

function pickStorage() {
  if (native) {
    return {
      getItem: () => native.initial ?? null,
      setItem: (_k, v) => {
        native.initial = v;
        post('store', v);
      },
    };
  }
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

if (native) document.documentElement.classList.add('native');
const store = createStore(pickStorage());
let selected = toDateKey(new Date());
let drag = null;
let editingId = null;
let lastPlace = '';

// ---------- 渲染 ----------

function applyTheme() {
  const { theme } = store.state.settings;
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
  $('themeBtn').textContent = { system: '主题：跟随系统', light: '主题：浅色', dark: '主题：深色' }[theme];
  document.documentElement.dataset.palette = store.state.settings.palette;
  $('paletteSel').value = store.state.settings.palette;
}

/** 图例：当前视图里出现的分类各是什么颜色 */
function legend(tasks) {
  const cats = [...new Set(tasks.map((t) => t.category))].sort((a, b) => colorIndex(a) - colorIndex(b) || a.localeCompare(b));
  return h('div', { class: 'legend' },
    cats.length > 1 || cats[0] ? cats.map((c) => h('span', { class: `lg c${colorIndex(c)}` }, h('i'), c || '未分类')) : null,
    h('span', { class: 'chart-hint' }, '在时间刻度上拖动框选时段，回车删除'));
}

/** 横轴窗口：默认 9–22 点，扩到能装下所有任务；看今天时总把「现在」框进去，红线始终可见 */
function windowFor(tasks, includesToday, now) {
  if (store.state.settings.fullDay) return [0, DAY_MIN];
  const n = minutesOf(now);
  const extra = includesToday ? [{ start: n, end: Math.min(DAY_MIN, n + 1) }] : [];
  return viewWindow([...tasks, ...extra], [9 * 60, 22 * 60]);
}

function render() {
  const now = new Date();
  const today = toDateKey(now);
  const { tasks, settings } = store.state;
  const dayTasks = tasksOn(tasks, selected);
  const isWeek = settings.view === 'week';

  document.querySelectorAll('.seg [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === settings.view)));
  $('fullDayBtn').setAttribute('aria-pressed', String(settings.fullDay));
  $('prevBtn').setAttribute('aria-label', isWeek ? '上一周' : '上一天');
  $('nextBtn').setAttribute('aria-label', isWeek ? '下一周' : '下一天');
  const days = weekDays(selected);
  const md = (d) => dateLabel(d).split(' ')[0];
  $('dayTitle').textContent = isWeek ? `${md(days[0])} – ${md(days[6])}` : md(selected);
  const rel = { [today]: '今天', [addDays(today, 1)]: '明天', [addDays(today, -1)]: '昨天' }[selected];
  $('daySub').textContent = isWeek ? (days.includes(today) ? '本周' : '') : [dateLabel(selected).split(' ')[1], rel].filter(Boolean).join(' · ');
  $('todayBtn').hidden = isWeek ? days.includes(today) : selected === today;
  $('undoBtn').disabled = !store.canUndo;
  $('fullDayBtn').textContent = settings.fullDay ? '✓ 显示全天 0–24 点' : '显示全天 0–24 点';
  applyTheme();

  renderSidebar(dayTasks, now);

  const chart = $('chart');
  if (isWeek) {
    const tasksByDay = new Map(days.map((d) => [d, tasksOn(tasks, d)]));
    const weekTasks = [...tasksByDay.values()].flat();
    const win = windowFor(weekTasks, days.includes(today), now);
    chart.replaceChildren(renderWeek({ days, tasksByDay, win, now, selected, conflicts: findConflicts(weekTasks) }), legend(weekTasks) ?? '');
  } else {
    const win = windowFor(dayTasks, selected === today, now);
    chart.replaceChildren(renderDay({ date: selected, tasks: dayTasks, win, now, conflicts: findConflicts(dayTasks) }), legend(dayTasks) ?? '');
  }
  markNarrow();

  const place = `${settings.view}|${selected}|${settings.fullDay}`;
  if (place !== lastPlace) {
    lastPlace = place;
    selection = null;
    scrollToFocus(isWeek ? days.includes(today) : selected === today, dayTasks, now);
  }

  drawSelection();

  const cats = [...new Set(tasks.map((t) => t.category).filter(Boolean))].sort();
  $('catList').replaceChildren(...cats.map((c) => h('option', { value: c })));
  updatePreview();

  const banner = $('banner');
  banner.hidden = store.saveOk;
  if (!store.saveOk) banner.textContent = '数据没能保存：请及时「导出」备份。';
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
    if (overflows(bar) || bar.clientWidth < 44) bar.classList.add('narrow');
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

// ---------- 左侧栏：进度 + 待办清单 ----------

function renderSidebar(dayTasks, now) {
  const s = summarize(dayTasks);
  const pct = s.total ? (s.done / s.total) * 100 : 0;
  $('stats').replaceChildren(
    h('div', { class: 'stats-line' },
      h('b', {}, s.total ? `${s.done} / ${s.total} 完成` : '今天还没有安排'),
      s.total ? h('span', {}, `共 ${formatDuration(s.plannedMin)}`) : null),
    h('i', { class: 'progress', style: { '--pct': `${pct}%` } }),
  );
  const list = $('list');
  if (!dayTasks.length) {
    list.replaceChildren(h('li', { class: 'empty' }, '在上面说一句话，或在右侧甘特图里拖出一个时间段。'));
    return;
  }
  const conflicts = findConflicts(dayTasks);
  list.replaceChildren(...dayTasks.map((t) => {
    const status = taskStatus(t, now);
    return h('li', {
      class: `item${t.done ? ' is-done' : ''}`,
      dataset: { id: t.id },
      title: t.done ? '单击标为未完成' : '单击标为已完成',
      onclick: (e) => { if (!e.target.closest('.item-edit')) toggleDone(t.id); },
    },
    h('span', { class: `ck${t.done ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': t.title }),
    h('div', { class: 'item-main' },
      h('b', {}, t.title),
      h('small', {},
        h('span', {}, `${formatHM(t.start)}–${formatHM(t.end)}`),
        h('span', {}, formatDuration(t.end - t.start)),
        status === 'active' ? h('span', { class: 'live' }, '进行中') : null,
        status === 'overdue' ? h('span', { class: 'late' }, '已过时') : null,
        conflicts.has(t.id) ? h('span', { class: 'clash', title: '与其它任务时间重叠' }, '重叠') : null)),
    h('i', { class: `cat c${colorIndex(t.category)}`, title: t.category || '未分类' }),
    h('button', { type: 'button', class: 'item-edit', title: '编辑', 'aria-label': `编辑：${t.title}`, onclick: () => openEditor(t) }, '✎'));
  }));
}

function toggleDone(id) {
  const t = store.state.tasks.find((x) => x.id === id);
  if (t) store.update(id, { done: !t.done });
}

// ---------- 一句话添加：边输边预览 ----------

const quickInput = $('quickInput');

function parseQuick() {
  return parseQuickAdd(quickInput.value, {
    now: new Date(),
    baseDate: selected,
    startFor: (d) => suggestStart(tasksOn(store.state.tasks, d), d),
  });
}

function updatePreview() {
  const box = $('quickPreview');
  if (!quickInput.value.trim()) {
    box.hidden = true;
    return;
  }
  const r = parseQuick();
  box.hidden = false;
  if (r.error) {
    box.className = 'preview bad';
    box.replaceChildren(r.error);
    return;
  }
  box.className = 'preview';
  box.replaceChildren(
    h('span', { class: `pv${r.date !== selected ? ' pv-hot' : ''}` }, h('i', {}, '日期'), dateLabel(r.date)),
    h('span', { class: `pv${r.timeGiven ? '' : ' pv-soft'}` }, h('i', {}, '时间'),
      `${formatHM(r.start)}–${formatHM(r.end)}（${formatDuration(r.end - r.start)}）${r.timeGiven ? '' : ' · 自动排'}`),
    h('span', { class: 'pv' }, h('i', {}, '事项'), r.title),
    h('span', { class: `pv${r.categoryInferred ? ' pv-soft' : ''}` }, h('i', {}, '分类'),
      r.category ? `${r.category}${r.categoryInferred ? ' · 猜的' : ''}` : '未分类'),
  );
}
quickInput.addEventListener('input', updatePreview);

$('quickForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const r = parseQuick();
  if (r.error) {
    updatePreview();
    return;
  }
  const { title, date, start, end, category } = r;
  store.add(normalizeTask({ id: uid(), title, date, start, end, category, createdAt: Date.now() }));
  quickInput.value = '';
  updatePreview();
  if (date !== selected) {
    toast(`已添加到 ${dateLabel(date)} ${formatHM(start)}`, '去看看', () => { selected = date; render(); });
  }
});

// ---------- 编辑弹窗 ----------

const editor = $('editor');
const form = $('editorForm');
const timeValue = (m) => (m >= DAY_MIN ? '23:59' : formatHM(m));

function openEditor(task, preset = {}) {
  editingId = task?.id ?? null;
  const t = task ?? { title: '', category: '', note: '', done: false, ...preset };
  $('editorTitle').textContent = task ? '编辑任务' : '新建任务';
  form.title.value = t.title;
  setEditorDate(t.date);
  form.start.value = timeValue(t.start);
  form.end.value = timeValue(t.end);
  form.category.value = t.category;
  form.note.value = t.note;
  form.done.checked = t.done;
  $('deleteBtn').hidden = !task;
  $('editorError').hidden = true;
  editor.showModal();
  form.title.focus();
}

function setEditorDate(d) {
  form.date.value = d;
  $('editDateBtn').textContent = dateLabel(d);
}
$('editDateBtn').addEventListener('click', () => {
  toggleCalendar(document.querySelector('.date-wrap'), $('editDateBtn'), { value: form.date.value, marks: hasTasksOn, onPick: setEditorDate });
});
editor.addEventListener('close', closeCalendar);

function editorError(msg) {
  const p = $('editorError');
  p.textContent = msg;
  p.hidden = false;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const start = parseHM(form.start.value);
  let end = parseHM(form.end.value);
  if (end === DAY_MIN - 1) end = DAY_MIN;
  const raw = {
    id: editingId ?? uid(),
    title: form.title.value,
    date: form.date.value,
    start,
    end,
    category: form.category.value,
    note: form.note.value,
    done: form.done.checked,
    createdAt: editingId ? store.state.tasks.find((x) => x.id === editingId)?.createdAt : Date.now(),
  };
  if (!raw.title.trim()) return editorError('请写上要做的事');
  if (!isValidDateKey(raw.date)) return editorError('请选择日期');
  if (start == null || end == null) return editorError('请填写开始和结束时间');
  if (end <= start) return editorError('结束时间要晚于开始时间');
  const task = normalizeTask(raw);
  if (editingId) store.update(editingId, task);
  else store.add(task);
  if (task.date !== selected && store.state.settings.view === 'day') selected = task.date;
  editor.close();
  render();
});

$('cancelBtn').addEventListener('click', () => editor.close());
editor.addEventListener('click', (e) => { if (e.target === editor) editor.close(); });
$('deleteBtn').addEventListener('click', () => {
  const t = store.state.tasks.find((x) => x.id === editingId);
  if (!t) return;
  store.remove(t.id);
  editor.close();
  toast(`已删除「${t.title}」`, '撤销', () => store.undo());
});

// ---------- 提示条 ----------

let toastTimer;
function toast(msg, actionLabel, onAction) {
  const el = $('toast');
  el.replaceChildren(h('span', {}, msg),
    actionLabel ? h('button', { type: 'button', onclick: () => { onAction(); el.hidden = true; } }, actionLabel) : null);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

// ---------- 甘特图拖拽 ----------

const chart = $('chart');

chart.addEventListener('click', (e) => {
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    const t = store.state.tasks.find((x) => x.id === edit.dataset.edit);
    if (t) openEditor(t);
    return;
  }
  const toggle = e.target.closest('[data-toggle]');
  if (toggle) {
    toggleDone(toggle.dataset.toggle);
    return;
  }
  const pick = e.target.closest('[data-pick]');
  if (pick) {
    selected = pick.dataset.pick;
    store.setSettings({ view: 'day' });
  }
});

chart.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || drag) return;
  // 让焦点离开输入框，否则之后的 ⌘Z 会被当成输入框里的撤销
  if (e.target.closest('.g-axis, .g-track') && document.activeElement?.matches('input, textarea')) document.activeElement.blur();
  const ax = e.target.closest('.g-axis');
  if (ax) {
    // 在时间轴上拖：框选时段
    const rect = ax.getBoundingClientRect();
    const win = [Number(ax.dataset.lo), Number(ax.dataset.hi)];
    const minuteAt = (x) => clamp(win[0] + ((x - rect.left) / rect.width) * (win[1] - win[0]), win[0], win[1]);
    drag = { kind: 'select', x0: e.clientX, minuteAt, a: minuteAt(e.clientX), moved: false, dates: selectionDates() };
    selection = null;
    drawSelection();
    chart.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  const tr = e.target.closest('.g-track');
  if (!tr) return;
  const rect = tr.getBoundingClientRect();
  const win = [Number(tr.dataset.lo), Number(tr.dataset.hi)];
  const ppm = rect.width / (win[1] - win[0]);
  const minuteAt = (x) => win[0] + (x - rect.left) / ppm;
  const barEl = e.target.closest('.g-bar');
  if (barEl) {
    const t = store.state.tasks.find((x) => x.id === barEl.dataset.id);
    if (!t) return;
    const cl = e.target.classList;
    const mode = cl.contains('h-l') ? 'start' : cl.contains('h-r') ? 'end' : 'move';
    drag = { kind: 'bar', task: t, mode, x0: e.clientX, ppm, win, el: barEl, moved: false, cur: { start: t.start, end: t.end } };
    barEl.classList.add('dragging');
  } else {
    const ghost = h('div', { class: 'g-bar ghost', style: { '--lane': 0 } }, h('span', { class: 'bar-text' }));
    drag = { kind: 'new', date: tr.dataset.date, x0: e.clientX, minuteAt, win, a: minuteAt(e.clientX), ghost, track: tr, moved: false };
  }
  chart.setPointerCapture(e.pointerId);
  e.preventDefault();
});

chart.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x0;
  if (!drag.moved && Math.abs(dx) < 4) return;
  drag.moved = true;
  if (drag.kind === 'select') {
    const b = drag.minuteAt(e.clientX);
    drag.cur = { dates: drag.dates, start: snap(Math.min(drag.a, b)), end: snap(Math.max(drag.a, b)) };
    drawSelection(drag.cur);
  } else if (drag.kind === 'bar') {
    const { start, end } = drag.task;
    const delta = dx / drag.ppm;
    drag.cur = drag.mode === 'move' ? moveRange(start, end, delta)
      : drag.mode === 'start' ? resizeStart(start, end, start + delta)
        : resizeEnd(start, end, end + delta);
    Object.assign(drag.el.style, barGeometry(drag.win, drag.cur.start, drag.cur.end));
    const moved = { ...drag.task, ...drag.cur };
    const inDay = Boolean(drag.el.closest('.gantt.day'));
    fillBarText(drag.el.querySelector('.bar-text'), moved, inDay);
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
    selection = !cancelled && d.moved && d.cur && d.cur.end - d.cur.start >= SNAP ? d.cur : null;
    drawSelection();
    return;
  }
  if (cancelled) return render();
  if (d.kind === 'bar') {
    if (!d.moved) return openEditor(d.task);
    if (d.cur.start !== d.task.start || d.cur.end !== d.task.end) store.update(d.task.id, d.cur);
    else render();
  } else {
    const r = d.moved ? d.cur : rangeFromDrag(d.a, d.a);
    openEditor(null, { date: d.date, ...r });
  }
}
chart.addEventListener('pointerup', (e) => endDrag(e, false));
chart.addEventListener('pointercancel', (e) => endDrag(e, true));

// ---------- 时间轴框选：批量删除 / 完成 ----------

let selection = null; // { dates, start, end }
const selectionDates = () => (store.state.settings.view === 'week' ? weekDays(selected) : [selected]);
const pickedTasks = (sel = selection) => (sel ? tasksInRange(store.state.tasks, sel.dates, sel.start, sel.end) : []);

function drawSelection(live) {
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
  const picked = pickedTasks(sel);
  const range = `${formatHM(sel.start)}–${formatHM(sel.end)}`;
  body.append(h('div', { class: 'g-sel', style }));
  axis.append(h('div', { class: 'g-axis-sel', style }, h('span', {}, `${range} · ${picked.length} 项`)));
  for (const t of picked) {
    document.querySelectorAll(`.g-bar[data-id="${CSS.escape(t.id)}"], .g-row[data-id="${CSS.escape(t.id)}"], .item[data-id="${CSS.escape(t.id)}"]`)
      .forEach((el) => el.classList.add('picked'));
  }
  if (live) {
    bar.hidden = true;
    return;
  }
  const where = sel.dates.length > 1 ? '本周每天' : dateLabel(sel.dates[0]);
  $('selInfo').textContent = picked.length ? `已选 ${where} ${range} 的 ${picked.length} 项` : `${where} ${range} 没有任务`;
  $('selDelete').disabled = !picked.length;
  $('selDone').disabled = !picked.some((t) => !t.done);
  bar.hidden = false;
}

function clearSelection() {
  selection = null;
  drawSelection();
}

function deleteSelection() {
  const ids = new Set(pickedTasks().map((t) => t.id));
  if (!ids.size) return;
  selection = null;
  store.commit((ts) => ts.filter((t) => !ids.has(t.id)));
  toast(`已删除 ${ids.size} 项`, '撤销', () => store.undo());
}

$('selDelete').addEventListener('click', deleteSelection);
$('selDone').addEventListener('click', () => {
  const ids = new Set(pickedTasks().filter((t) => !t.done).map((t) => t.id));
  if (!ids.size) return;
  selection = null;
  store.commit((ts) => ts.map((t) => (ids.has(t.id) ? { ...t, done: true } : t)));
  toast(`已把 ${ids.size} 项标为完成`, '撤销', () => store.undo());
});
$('selCancel').addEventListener('click', clearSelection);

// 清单与甘特条互相高亮
function highlight(id, on) {
  document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach((el) => el.classList.toggle('hl', on));
}
for (const root of [chart, $('list')]) {
  root.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-id]'); if (el && !drag) highlight(el.dataset.id, true); });
  root.addEventListener('pointerout', (e) => { const el = e.target.closest('[data-id]'); if (el) highlight(el.dataset.id, false); });
}

// ---------- 顶栏与面板 ----------

const hasTasksOn = (d) => store.state.tasks.some((t) => t.date === d);
$('titleBtn').addEventListener('click', () => {
  toggleCalendar(document.querySelector('.nav'), $('titleBtn'), { value: selected, marks: hasTasksOn, onPick: goTo });
});

const moreBtn = $('moreBtn');
const moreMenu = $('moreMenu');
function setMenu(open) {
  moreMenu.hidden = !open;
  moreBtn.setAttribute('aria-expanded', String(open));
}
moreBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(moreMenu.hidden); });
document.addEventListener('click', (e) => { if (!moreMenu.hidden && !e.target.closest('.more')) setMenu(false); });
moreMenu.addEventListener('click', (e) => { if (e.target.closest('.pop-item')) setMenu(false); });

const step = () => (store.state.settings.view === 'week' ? 7 : 1);
const goTo = (d) => { selected = d; render(); };
$('prevBtn').addEventListener('click', () => goTo(addDays(selected, -step())));
$('nextBtn').addEventListener('click', () => goTo(addDays(selected, step())));
$('todayBtn').addEventListener('click', () => goTo(toDateKey(new Date())));
document.querySelectorAll('.seg [data-view]').forEach((b) => b.addEventListener('click', () => store.setSettings({ view: b.dataset.view })));
$('fullDayBtn').addEventListener('click', () => store.setSettings({ fullDay: !store.state.settings.fullDay }));
$('paletteSel').addEventListener('change', (e) => store.setSettings({ palette: e.target.value }));
$('themeBtn').addEventListener('click', () => {
  const order = ['system', 'light', 'dark'];
  store.setSettings({ theme: order[(order.indexOf(store.state.settings.theme) + 1) % 3] });
});

$('postponeBtn').addEventListener('click', () => {
  const r = postponeUnfinished(store.state.tasks, selected);
  if (!r.moved) return toast('这一天没有未完成的任务');
  store.commit(() => r.tasks);
  toast(`已把 ${r.moved} 项顺延到 ${dateLabel(addDays(selected, 1))}`, '撤销', () => store.undo());
});
const undo = () => { if (store.undo()) toast('已撤销'); };
$('undoBtn').addEventListener('click', undo);

function exportData() {
  const name = `todo-gantt-${toDateKey(new Date()).replaceAll('-', '')}.json`;
  const content = serializeState(store.state);
  if (native) return post('exportFile', { name, content });
  const blob = new Blob([content], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const importData = () => $('importFile').click();
$('exportBtn').addEventListener('click', exportData);
$('importBtn').addEventListener('click', importData);
$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const r = parseState(await file.text());
  if (r.error) return toast(`导入失败：${r.error}`);
  store.commit((ts) => mergeTasks(ts, r.tasks));
  toast(`已导入 ${r.tasks.length} 项${r.skipped ? `，跳过 ${r.skipped} 项无效数据` : ''}`, '撤销', () => store.undo());
});

document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !typing && !editor.open) {
    e.preventDefault();
    undo();
    return;
  }
  if (e.key === 'Escape' && calendarOpen()) {
    e.preventDefault(); // 在编辑框里按 Esc 只收日历，不关编辑框
    closeCalendar();
    return;
  }
  if (e.key === 'Escape' && !moreMenu.hidden) {
    setMenu(false);
    return;
  }
  if (e.key === 'Escape' && selection && !editor.open) {
    clearSelection();
    return;
  }
  // 框选之后：回车 / Delete 直接删除，Esc 取消
  if ((e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace') && selection && !typing && !editor.open && !e.isComposing) {
    e.preventDefault();
    deleteSelection();
    return;
  }
  if (typing || editor.open || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'n') { e.preventDefault(); quickInput.focus(); }
  else if (k === 'arrowleft') $('prevBtn').click();
  else if (k === 'arrowright') $('nextBtn').click();
  else if (k === 't') $('todayBtn').click();
  else if (k === 'd') store.setSettings({ view: 'day' });
  else if (k === 'w') store.setSettings({ view: 'week' });
});

store.subscribe(() => { if (!drag) render(); });
setInterval(() => { if (!drag) render(); }, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !drag) render(); });
if ('ResizeObserver' in window) new ResizeObserver(() => { if (!drag) markNarrow(); }).observe($('chart'));

// ---------- 外部写入（CLI / MCP）：原生层发现 data.json 变了就调这里 ----------

const flashIds = new Set();
function flash() {
  flashIds.forEach((id) => document.querySelectorAll(`.g-bar[data-id="${CSS.escape(id)}"], .g-row[data-id="${CSS.escape(id)}"], .item[data-id="${CSS.escape(id)}"]`)
    .forEach((el) => el.classList.add('flash')));
}
store.subscribe(() => requestAnimationFrame(flash));

function externalUpdate(text) {
  const r = parseState(text);
  if (r.error) return;
  const before = new Map(store.state.tasks.map((t) => [t.id, t]));
  const after = new Map(r.tasks.map((t) => [t.id, t]));
  const added = r.tasks.filter((t) => !before.has(t.id));
  const changed = r.tasks.filter((t) => before.has(t.id) && JSON.stringify(before.get(t.id)) !== JSON.stringify(t));
  const removed = store.state.tasks.filter((t) => !after.has(t.id)).length;
  if (!added.length && !changed.length && !removed) return;
  [...added, ...changed].forEach((t) => flashIds.add(t.id));
  setTimeout(() => flashIds.clear(), 2500);
  store.replaceTasks(r.tasks);
  const parts = [added.length && `新增 ${added.length}`, changed.length && `修改 ${changed.length}`, removed && `删除 ${removed}`].filter(Boolean);
  const elsewhere = added.length === 1 && added[0].date !== selected ? added[0] : null;
  if (elsewhere) toast(`外部写入：新增「${elsewhere.title}」到 ${dateLabel(elsewhere.date)}`, '去看看', () => goTo(elsewhere.date));
  else toast(`外部写入：${parts.join(' · ')}`, '撤销', () => store.undo());
}

// 给 Mac App 菜单调用
window.todoApp = {
  externalUpdate,
  newTask: () => { if (!editor.open) { quickInput.focus(); quickInput.select(); } },
  undo,
  setView: (view) => store.setSettings({ view }),
  today: () => goTo(toDateKey(new Date())),
  prev: () => $('prevBtn').click(),
  next: () => $('nextBtn').click(),
  exportData,
  importData,
};

// 调试 / 截图用：?demo 载入一组示例（仅当当天为空）
if (new URLSearchParams(location.search).has('demo') && !tasksOn(store.state.tasks, selected).length) {
  const demo = [
    ['08:30', '09:00', '晨间计划', '生活', true], ['09:00', '10:30', '写周报', '工作', true],
    ['10:00', '11:00', '需求评审会', '工作', false], ['11:00', '12:00', '代码 Review', '工作', false],
    ['14:00', '16:00', '开发：甘特图拖拽', '工作', false], ['16:30', '17:15', '英语听力', '学习', false],
    ['19:00', '20:00', '健身', '运动', false], ['21:00', '22:00', '读书', '学习', false],
  ];
  store.commit((ts) => [...ts, ...demo.map(([s, e, title, category, done]) => normalizeTask({ title, category, done, start: s, end: e, date: selected }))]);
}

render();
post('ready', 'ok');

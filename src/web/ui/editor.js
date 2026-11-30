// 编辑 / 新建任务的弹窗
import { $ } from '../dom.js';
import { DAY_MIN, formatHM, parseHM } from '../../domain/time.js';
import { dateLabel, isValidDateKey } from '../../domain/dates.js';
import { normalizeTask, uid } from '../../domain/task.js';
import { closeCalendar, toggleCalendar } from '../calendar.js';

// <input type=time> 放不下 24:00，用 23:59 表示一天结束
const timeValue = (m) => (m >= DAY_MIN ? '23:59' : formatHM(m));

export function setupEditor(app) {
  const dialog = $('editor');
  const form = $('editorForm');
  let editingId = null;

  function setDate(d) {
    form.date.value = d;
    $('editDateBtn').textContent = dateLabel(d);
  }

  function showError(msg) {
    const p = $('editorError');
    p.textContent = msg;
    p.hidden = false;
  }

  /** task 为空时是新建，preset 给新建的默认值（日期、时间段） */
  function open(task, preset = {}) {
    editingId = task?.id ?? null;
    const t = task ?? { title: '', category: '', note: '', done: false, ...preset };
    $('editorTitle').textContent = task ? '编辑任务' : '新建任务';
    form.title.value = t.title;
    setDate(t.date);
    form.start.value = timeValue(t.start);
    form.end.value = timeValue(t.end);
    form.category.value = t.category;
    form.note.value = t.note;
    form.done.checked = t.done;
    $('deleteBtn').hidden = !task;
    $('editorError').hidden = true;
    dialog.showModal();
    form.title.focus();
  }

  $('editDateBtn').addEventListener('click', () => {
    toggleCalendar(form.querySelector('.date-wrap'), $('editDateBtn'), { value: form.date.value, marks: app.hasTasksOn, onPick: setDate });
  });
  dialog.addEventListener('close', closeCalendar);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const start = parseHM(form.start.value);
    let end = parseHM(form.end.value);
    if (end === DAY_MIN - 1) end = DAY_MIN;
    if (!form.title.value.trim()) return showError('请写上要做的事');
    if (!isValidDateKey(form.date.value)) return showError('请选择日期');
    if (start == null || end == null) return showError('请填写开始和结束时间');
    if (end <= start) return showError('结束时间要晚于开始时间');
    const task = normalizeTask({
      id: editingId ?? uid(),
      title: form.title.value,
      date: form.date.value,
      start,
      end,
      category: form.category.value,
      note: form.note.value,
      done: form.done.checked,
      createdAt: editingId ? app.store.state.tasks.find((x) => x.id === editingId)?.createdAt : Date.now(),
    });
    if (editingId) app.store.update(editingId, task);
    else app.store.add(task);
    const followsTask = task.date !== app.selected && app.store.state.settings.view === 'day';
    dialog.close();
    if (followsTask) app.goTo(task.date); // 改到别的日期：跟过去
    else app.render();
  });

  $('cancelBtn').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  $('deleteBtn').addEventListener('click', () => {
    const t = app.store.state.tasks.find((x) => x.id === editingId);
    if (!t) return;
    app.store.remove(t.id);
    dialog.close();
    app.toast(`已删除「${t.title}」`, '撤销', () => app.store.undo());
  });

  return {
    open,
    get isOpen() {
      return dialog.open;
    },
  };
}

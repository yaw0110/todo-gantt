// 左侧栏：当天完成进度 + 待办清单（单击切换完成，✎ 编辑）
import { $, h } from '../dom.js';
import { formatDuration, formatHM } from '../../domain/time.js';
import { colorIndex, findConflicts, summarize, taskStatus } from '../../domain/task.js';

export function renderSidebar(app, dayTasks, now) {
  const s = summarize(dayTasks);
  const pct = s.total ? (s.done / s.total) * 100 : 0;
  $('stats').replaceChildren(
    h('div', { class: 'stats-line' },
      h('b', {}, s.total ? `${s.done} / ${s.total} 完成` : '这一天还没有安排'),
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
      onclick: (e) => { if (!e.target.closest('.item-edit')) app.toggleDone(t.id); },
    },
    h('span', { class: `ck${t.done ? ' is-on' : ''}`, role: 'checkbox', 'aria-checked': String(t.done), 'aria-label': t.title }),
    h('div', { class: 'item-main' },
      h('b', {}, t.title),
      h('small', {},
        h('span', {}, `${formatHM(t.start)}–${formatHM(t.end)}`),
        h('span', {}, formatDuration(t.end - t.start)),
        status === 'active' ? h('span', { class: 'live' }, '进行中') : null,
        status === 'overdue' ? h('span', { class: 'late' }, '已过时') : null,
        conflicts.has(t.id) ? h('span', { class: 'clash', title: '与其它任务时间重叠' }, '重叠') : null)),
    h('i', { class: `cat c${colorIndex(t.category)}`, title: t.category || '未分类' }),
    h('button', { type: 'button', class: 'item-edit', title: '编辑', 'aria-label': `编辑：${t.title}`, onclick: () => app.openEditor(t) }, '✎'));
  }));
}

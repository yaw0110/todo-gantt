// 一句话添加：边输边在框内预览解析结果，回车保存
import { $, h } from '../dom.js';
import { parseTaskText } from '../../domain/ops.js';
import { formatDuration, formatHM } from '../../domain/time.js';
import { dateLabel } from '../../domain/dates.js';
import { normalizeTask, uid } from '../../domain/task.js';

export function setupQuickAdd(app) {
  const input = $('quickInput');
  const box = $('quickPreview');

  const parse = () => parseTaskText(app.store.state.tasks, input.value, { baseDate: app.selected });

  function updatePreview() {
    if (!input.value.trim()) {
      box.hidden = true;
      return;
    }
    const r = parse();
    box.hidden = false;
    if (r.error) {
      box.className = 'preview bad';
      box.replaceChildren(r.error);
      return;
    }
    box.className = 'preview';
    box.replaceChildren(
      h('span', { class: `pv${r.date !== app.selected ? ' pv-hot' : ''}` }, h('i', {}, '日期'), dateLabel(r.date)),
      h('span', { class: `pv${r.timeGiven ? '' : ' pv-soft'}` }, h('i', {}, '时间'),
        `${formatHM(r.start)}–${formatHM(r.end)}（${formatDuration(r.end - r.start)}）${r.timeGiven ? '' : ' · 自动排'}`),
      h('span', { class: 'pv' }, h('i', {}, '事项'), r.title),
      h('span', { class: `pv${r.categoryInferred ? ' pv-soft' : ''}` }, h('i', {}, '分类'),
        r.category ? `${r.category}${r.categoryInferred ? ' · 猜的' : ''}` : '未分类'),
    );
  }

  input.addEventListener('input', updatePreview);
  $('quickForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const r = parse();
    if (r.error) {
      updatePreview();
      return;
    }
    const { title, date, start, end, category } = r;
    app.store.add(normalizeTask({ id: uid(), title, date, start, end, category, createdAt: Date.now() }));
    input.value = '';
    updatePreview();
    if (date !== app.selected) app.toast(`已添加到 ${dateLabel(date)} ${formatHM(start)}`, '去看看', () => app.goTo(date));
  });

  return {
    updatePreview,
    focus() {
      input.focus();
      input.select();
    },
  };
}

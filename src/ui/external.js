// 外部写入：CLI / MCP 改了 data.json，Mac App 的原生层发现后调 externalUpdate(新内容)。
// 换上新数据（进撤销栈）、提示改了什么、让新增 / 改动的任务闪一下。
import { markTask } from '../dom.js';
import { dateLabel, parseState } from '../core.js';

const FLASH_MS = 2500;

export function setupExternal(app) {
  const flashIds = new Set();
  app.store.subscribe(() => requestAnimationFrame(() => flashIds.forEach((id) => markTask(id, 'flash'))));

  return function externalUpdate(text) {
    const r = parseState(text);
    if (r.error) return;
    const before = new Map(app.store.state.tasks.map((t) => [t.id, t]));
    const after = new Set(r.tasks.map((t) => t.id));
    const added = r.tasks.filter((t) => !before.has(t.id));
    const changed = r.tasks.filter((t) => before.has(t.id) && JSON.stringify(before.get(t.id)) !== JSON.stringify(t));
    const removed = app.store.state.tasks.filter((t) => !after.has(t.id)).length;
    if (!added.length && !changed.length && !removed) return;
    [...added, ...changed].forEach((t) => flashIds.add(t.id));
    setTimeout(() => flashIds.clear(), FLASH_MS);
    app.store.replaceTasks(r.tasks);
    const elsewhere = added.length === 1 && added[0].date !== app.selected ? added[0] : null;
    if (elsewhere) {
      app.toast(`外部写入：新增「${elsewhere.title}」到 ${dateLabel(elsewhere.date)}`, '去看看', () => app.goTo(elsewhere.date));
      return;
    }
    const parts = [added.length && `新增 ${added.length}`, changed.length && `修改 ${changed.length}`, removed && `删除 ${removed}`].filter(Boolean);
    app.toast(`外部写入：${parts.join(' · ')}`, '撤销', () => app.store.undo());
  };
}

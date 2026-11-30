// 外部写入：CLI / MCP 改了 data.json，Mac App 的原生层发现后调 externalUpdate(新内容, 原生层上次见到的内容, 是否必须写回)。
// 第三个参数为 true：原生层刚拒绝了页面的一次写入（文件已被外部改过），合并后必须再存一次，否则那次改动只留在内存里。
// 与 App 里还没写进文件的改动做三方合并（谁的改动都不丢）；合并结果和文件不同就写回。
// 提示改了什么、让新增 / 改动的任务闪一下，整个过程可撤销。
import { markTask } from '../dom.js';
import { dateLabel } from '../../domain/dates.js';
import { mergeThreeWay, parseState, sameTaskList } from '../../domain/state.js';

const FLASH_MS = 2500;

export function setupExternal(app) {
  const flashIds = new Set();
  app.store.subscribe(() => requestAnimationFrame(() => flashIds.forEach((id) => markTask(id, 'flash'))));

  return function externalUpdate(text, baseText, mustSave = false) {
    if (app.store.blocked) return; // 本地存档读不出来时不碰数据
    const theirs = parseState(text);
    if (theirs.error) return;
    const ours = app.store.state.tasks;
    const base = baseText ? parseState(baseText) : null;
    const merged = base && !base.error ? mergeThreeWay(base.tasks, ours, theirs.tasks) : theirs.tasks;
    if (sameTaskList(merged, ours)) {
      if (mustSave || !sameTaskList(merged, theirs.tasks)) app.store.save();
      return;
    }

    const before = new Map(ours.map((t) => [t.id, t]));
    const after = new Set(merged.map((t) => t.id));
    const added = merged.filter((t) => !before.has(t.id));
    const changed = merged.filter((t) => before.has(t.id) && !sameTaskList([before.get(t.id)], [t]));
    const removed = ours.filter((t) => !after.has(t.id)).length;
    [...added, ...changed].forEach((t) => flashIds.add(t.id));
    setTimeout(() => flashIds.clear(), FLASH_MS);
    // 合并结果和文件不一样（App 里有没同步的改动）就写回去；一样就不必再写
    app.store.replaceTasks(merged, { persist: mustSave || !sameTaskList(merged, theirs.tasks) });

    const elsewhere = added.length === 1 && !changed.length && !removed && added[0].date !== app.selected ? added[0] : null;
    if (elsewhere) {
      app.toast(`外部写入：新增「${elsewhere.title}」到 ${dateLabel(elsewhere.date)}`, '去看看', () => app.goTo(elsewhere.date));
      return;
    }
    const parts = [added.length && `新增 ${added.length}`, changed.length && `修改 ${changed.length}`, removed && `删除 ${removed}`].filter(Boolean);
    app.toast(`外部写入：${parts.join(' · ')}`, '撤销', () => app.store.undo());
  };
}

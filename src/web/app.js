// 页面入口：建 store 与共享的 app 对象，装配各 UI 模块，管渲染节奏。
// 各模块只通过 app（store、当前日期、几个动作）互相协作，互不直接 import。
import { $, h } from './dom.js';
import { createStore } from './store.js';
import { connectRemote, native, notifyReady, pickStorage, server } from './platform.js';
import { toDateKey } from '../domain/dates.js';
import { normalizeTask, tasksOn } from '../domain/task.js';
import { toast } from './ui/toast.js';
import { renderSidebar } from './ui/sidebar.js';
import { setupQuickAdd } from './ui/quickadd.js';
import { setupEditor } from './ui/editor.js';
import { setupSelection } from './ui/selection.js';
import { setupChart } from './ui/chart.js';
import { renderReport } from './ui/report.js';
import { setupTopbar } from './ui/topbar.js';
import { setupKeys } from './ui/keys.js';
import { setupExternal } from './ui/external.js';

if (native) document.documentElement.classList.add('native');
if (server) document.documentElement.classList.add('server');
const store = createStore(pickStorage());

const app = {
  store,
  /** 当前看的日期（周视图里是这一天所在的周，报表里是参考日期） */
  selected: toDateKey(new Date()),
  /** 报表周期：week / month / last7 / last30 */
  reportPeriod: 'week',
  toast,
  render: () => {},
  openEditor: () => {},
  /** 换到某一天（保持当前视图） */
  goTo(date) {
    app.selected = date;
    app.render();
  },
  /** 切到日视图并看某一天（周视图、报表里点某天用） */
  showDay(date) {
    app.selected = date;
    store.setSettings({ view: 'day' });
  },
  toggleDone(id) {
    const t = store.state.tasks.find((x) => x.id === id);
    if (t) store.update(id, { done: !t.done });
  },
  undo() {
    if (store.undo()) toast('已撤销');
  },
  hasTasksOn: (date) => store.state.tasks.some((t) => t.date === date),
};

const selection = setupSelection(app);
const chart = setupChart(app, selection);
const editor = setupEditor(app);
const quick = setupQuickAdd(app);
const topbar = setupTopbar(app);
const externalUpdate = setupExternal(app);
setupKeys(app, { editor, selection, topbar, quick });
app.openEditor = editor.open;

// 服务模式：外部改动（agent、其它设备）推进来走同一套三方合并；连不上时提示
let syncStatus = 'ok';
connectRemote({
  onExternal: (text, base, mustSave) => externalUpdate(text, base, mustSave),
  onStatus: (status, detail) => {
    syncStatus = status === 'error' ? `error:${detail ?? ''}` : status;
    app.render();
  },
});

app.render = function render() {
  const now = new Date();
  const dayTasks = tasksOn(store.state.tasks, app.selected);
  topbar.render(now);
  renderSidebar(app, dayTasks, now);
  if (store.state.settings.view === 'report') {
    chart.hide();
    renderReport(app, now);
  } else {
    chart.render(now);
  }
  quick.updatePreview();
  const cats = [...new Set(store.state.tasks.map((t) => t.category).filter(Boolean))].sort();
  $('catList').replaceChildren(...cats.map((c) => h('option', { value: c })));
  $('banner').hidden = store.saveOk && syncStatus === 'ok';
  if (syncStatus === 'offline') $('banner').textContent = '连不上服务：改动先留在这个页面里，恢复连接后自动同步（先别关页面）。';
  else if (syncStatus.startsWith('error:')) $('banner').textContent = `服务拒绝了这次保存：${syncStatus.slice(6)}`;
  else if (store.blocked) $('banner').textContent = '数据文件读不出来，为保护原数据已暂停保存：这里的改动不会写入。请检查 data.json，或用「todo-gantt restore」从备份恢复。';
  else if (!store.saveOk) $('banner').textContent = '数据没能保存：请及时「导出」备份。';
};

// 渲染节奏：数据变了就画；每 30 秒刷新一次（状态、红线随时间走）；回到前台时刷新。拖动中不打断。
const renderIfIdle = () => { if (!chart.dragging) app.render(); };
store.subscribe(renderIfIdle);
setInterval(renderIfIdle, 30_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderIfIdle(); });

// 给 Mac App 的菜单与原生层调用
window.todoApp = {
  externalUpdate,
  newTask: () => { if (!editor.isOpen) quick.focus(); },
  /** 编辑菜单的 ⌘Z：在输入框里撤销文字，否则撤销任务改动 */
  smartUndo() {
    if (document.activeElement?.matches('input, textarea')) document.execCommand('undo');
    else if (!editor.isOpen) app.undo();
  },
  undo: app.undo,
  setView: (view) => store.setSettings({ view }),
  today: topbar.today,
  prev: topbar.prev,
  next: topbar.next,
  exportData: topbar.exportData,
  importData: topbar.importData,
};

// 调试 / 截图用：地址带 ?demo 且当天为空时，填一组示例
if (new URLSearchParams(location.search).has('demo') && !tasksOn(store.state.tasks, app.selected).length) {
  const demo = [
    ['08:30', '09:00', '晨间计划', '生活', true], ['09:00', '10:30', '写周报', '工作', true],
    ['10:00', '11:00', '需求评审会', '工作', false], ['11:00', '12:00', '代码 Review', '工作', false],
    ['14:00', '16:00', '开发：甘特图拖拽', '工作', false], ['16:30', '17:15', '英语听力', '学习', false],
    ['19:00', '20:00', '健身', '运动', false], ['21:00', '22:00', '读书', '学习', false],
  ];
  store.commit((ts) => [...ts, ...demo.map(([start, end, title, category, done]) => normalizeTask({ title, category, done, start, end, date: app.selected }))]);
}

app.render();
notifyReady();

// 服务模式：注册 service worker，浏览器里可「安装为应用」（需要 HTTPS 或 localhost）
if (server && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

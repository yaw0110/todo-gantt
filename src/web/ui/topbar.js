// 顶栏：‹ 日期 › / 今天 / 日周切换 / ⋯ 菜单（配色、主题、全天、顺延、撤销、导入导出）
import { $, h } from '../dom.js';
import { addDays, dateLabel, toDateKey, weekDays } from '../../domain/dates.js';
import { postponeUnfinished } from '../../domain/task.js';
import { PALETTES, mergeTasks, parseState, serializeState } from '../../domain/state.js';
import { toggleCalendar } from '../calendar.js';
import { REPORT_PERIODS, reportRange, shiftRange } from '../../domain/report.js';
import { saveFile } from '../platform.js';

const THEMES = ['system', 'light', 'dark'];
const THEME_LABEL = { system: '主题：跟随系统', light: '主题：浅色', dark: '主题：深色' };

export function setupTopbar(app) {
  const menuBtn = $('moreBtn');
  const menu = $('moreMenu');
  const paletteSel = $('paletteSel');
  paletteSel.replaceChildren(...Object.entries(PALETTES).map(([value, label]) => h('option', { value }, label)));

  function setMenu(open) {
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
  }

  function render(now) {
    const { settings } = app.store.state;
    const root = document.documentElement;
    const today = toDateKey(now);
    const isWeek = settings.view === 'week';
    const days = weekDays(app.selected);
    const md = (d) => dateLabel(d).split(' ')[0];

    document.querySelectorAll('.seg [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === settings.view)));
    const unit = settings.view === 'report' ? '个周期' : isWeek ? '周' : '天';
    $('prevBtn').setAttribute('aria-label', `上一${unit}`);
    $('nextBtn').setAttribute('aria-label', `下一${unit}`);
    const rel = { [today]: '今天', [addDays(today, 1)]: '明天', [addDays(today, -1)]: '昨天' }[app.selected];
    if (settings.view === 'report') {
      const range = reportRange(app.reportPeriod, app.selected);
      $('dayTitle').textContent = range.from === range.to ? md(range.from) : `${md(range.from)} – ${md(range.to)}`;
      $('daySub').textContent = `报表 · ${REPORT_PERIODS[app.reportPeriod]}`;
      $('todayBtn').hidden = range.from <= today && today <= range.to;
    } else {
      $('dayTitle').textContent = isWeek ? `${md(days[0])} – ${md(days[6])}` : md(app.selected);
      $('daySub').textContent = isWeek ? (days.includes(today) ? '本周' : '') : [dateLabel(app.selected).split(' ')[1], rel].filter(Boolean).join(' · ');
      $('todayBtn').hidden = isWeek ? days.includes(today) : app.selected === today;
    }

    const theme = settings.theme === 'system' ? null : settings.theme;
    if (root.getAttribute('data-theme') !== theme || root.dataset.palette !== settings.palette) {
      // 换主题 / 配色时颜色一步到位：先关掉过渡动画，否则按钮、输入框会停在旧颜色上过渡（后台窗口里甚至卡住）
      root.classList.add('no-transition');
      if (theme) root.setAttribute('data-theme', theme);
      else root.removeAttribute('data-theme');
      root.dataset.palette = settings.palette;
      void root.offsetWidth;
      setTimeout(() => root.classList.remove('no-transition'), 50);
    }
    paletteSel.value = settings.palette;
    $('themeBtn').textContent = THEME_LABEL[settings.theme];
    $('fullDayBtn').setAttribute('aria-pressed', String(settings.fullDay));
    $('fullDayBtn').textContent = settings.fullDay ? '✓ 显示全天 0–24 点' : '显示全天 0–24 点';
    $('undoBtn').disabled = !app.store.canUndo;
  }

  // 日期导航
  const step = () => (app.store.state.settings.view === 'week' ? 7 : 1);
  const move = (n) => {
    if (app.store.state.settings.view === 'report') app.goTo(shiftRange(app.reportPeriod, app.selected, n));
    else app.goTo(addDays(app.selected, n * step()));
  };
  const prev = () => move(-1);
  const next = () => move(1);
  const today = () => app.goTo(toDateKey(new Date()));
  $('prevBtn').addEventListener('click', prev);
  $('nextBtn').addEventListener('click', next);
  $('todayBtn').addEventListener('click', today);
  $('titleBtn').addEventListener('click', () => {
    toggleCalendar(document.querySelector('.nav'), $('titleBtn'), { value: app.selected, marks: app.hasTasksOn, onPick: app.goTo });
  });
  document.querySelectorAll('.seg [data-view]').forEach((b) => b.addEventListener('click', () => app.store.setSettings({ view: b.dataset.view })));

  // ⋯ 菜单
  menuBtn.addEventListener('click', (e) => { e.stopPropagation(); setMenu(menu.hidden); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.more')) setMenu(false); });
  menu.addEventListener('click', (e) => { if (e.target.closest('.pop-item')) setMenu(false); });
  paletteSel.addEventListener('change', (e) => app.store.setSettings({ palette: e.target.value }));
  $('themeBtn').addEventListener('click', () => {
    const { theme } = app.store.state.settings;
    app.store.setSettings({ theme: THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] });
  });
  $('fullDayBtn').addEventListener('click', () => app.store.setSettings({ fullDay: !app.store.state.settings.fullDay }));
  $('postponeBtn').addEventListener('click', () => {
    const r = postponeUnfinished(app.store.state.tasks, app.selected);
    if (!r.moved) return app.toast('这一天没有未完成的任务');
    app.store.commit(() => r.tasks);
    app.toast(`已把 ${r.moved} 项顺延到 ${dateLabel(addDays(app.selected, 1))}`, '撤销', () => app.store.undo());
  });
  $('undoBtn').addEventListener('click', app.undo);

  // 导入 / 导出
  const exportData = () => saveFile(`todo-gantt-${toDateKey(new Date()).replaceAll('-', '')}.json`, serializeState(app.store.state));
  const importData = () => $('importFile').click();
  $('exportBtn').addEventListener('click', exportData);
  $('importBtn').addEventListener('click', importData);
  $('importFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const r = parseState(await file.text());
    if (r.error) return app.toast(`导入失败：${r.error}`);
    app.store.commit((ts) => mergeTasks(ts, r.tasks));
    app.toast(`已导入 ${r.tasks.length} 项${r.skipped ? `，跳过 ${r.skipped} 项无效数据` : ''}`, '撤销', () => app.store.undo());
  });

  return {
    render,
    prev,
    next,
    today,
    exportData,
    importData,
    get menuOpen() {
      return !menu.hidden;
    },
    closeMenu: () => setMenu(false),
  };
}

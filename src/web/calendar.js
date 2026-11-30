// 自绘的月历小窗：替代系统日期选择器（WKWebView 里系统的那个选完不收起）。
// 选中日期、点外面、按 Esc 都会收起；同一时间只开一个。
import { h } from './dom.js';
import { addDays, parseDateKey, toDateKey, weekStart } from '../domain/dates.js';

let current = null; // { el, anchor }

export const calendarOpen = () => Boolean(current);

// 点月历和触发按钮以外的地方就收起（只在月历开着时监听）
function onOutside(e) {
  if (current && !current.el.contains(e.target) && !current.anchor.contains(e.target)) closeCalendar();
}

export function closeCalendar() {
  if (!current) return;
  current.anchor.setAttribute('aria-expanded', 'false');
  current.el.remove();
  current = null;
  document.removeEventListener('pointerdown', onOutside, true);
}

/**
 * @param {HTMLElement} host    挂在哪个容器里（需 position: relative）
 * @param {HTMLElement} anchor  触发按钮；再点一次就收起
 * @param {{ value: string, onPick: (d: string) => void, marks?: (d: string) => boolean }} opts
 */
export function toggleCalendar(host, anchor, { value, onPick, marks = () => false }) {
  if (current && current.anchor === anchor) {
    closeCalendar();
    return;
  }
  closeCalendar();
  const today = toDateKey(new Date());
  let month = (value || today).slice(0, 7);
  const el = h('div', { class: 'cal', role: 'dialog', 'aria-label': '选择日期' });

  const pick = (d) => {
    closeCalendar();
    onPick(d);
  };
  const shift = (n) => {
    const d = parseDateKey(`${month}-01`);
    d.setMonth(d.getMonth() + n);
    month = toDateKey(d).slice(0, 7);
    draw();
  };
  function draw() {
    const [y, m] = month.split('-').map(Number);
    const start = weekStart(`${month}-01`);
    const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    el.replaceChildren(
      h('div', { class: 'cal-head' },
        h('b', {}, `${m}月`, h('span', {}, String(y))),
        h('button', { type: 'button', class: 'cal-today', onclick: () => pick(today) }, '今天'),
        h('button', { type: 'button', class: 'cal-nav', 'aria-label': '上个月', onclick: () => shift(-1) }, '‹'),
        h('button', { type: 'button', class: 'cal-nav', 'aria-label': '下个月', onclick: () => shift(1) }, '›')),
      h('div', { class: 'cal-grid' },
        [...'一二三四五六日'].map((w) => h('span', { class: 'cal-w' }, w)),
        days.map((d) => h('button', {
          type: 'button',
          class: ['cal-d', d.slice(0, 7) !== month && 'out', d === today && 'today', d === value && 'sel', marks(d) && 'has'].filter(Boolean).join(' '),
          'aria-label': d,
          onclick: () => pick(d),
        }, h('span', {}, String(Number(d.slice(8))))))),
    );
  }
  draw();
  host.append(el);
  anchor.setAttribute('aria-expanded', 'true');
  current = { el, anchor };
  document.addEventListener('pointerdown', onOutside, true);
}

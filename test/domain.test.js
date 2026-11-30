import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from './helpers/domain.js';

test('parseHM / formatHM', () => {
  assert.equal(C.parseHM('9'), 540);
  assert.equal(C.parseHM('09:30'), 570);
  assert.equal(C.parseHM('9：05'), 545);
  assert.equal(C.parseHM('0930'), 570);
  assert.equal(C.parseHM('24:00'), 1440);
  assert.equal(C.parseHM('24:01'), null);
  assert.equal(C.parseHM('9:75'), null);
  assert.equal(C.parseHM('abc'), null);
  assert.equal(C.parseHM(600), 600);
  assert.equal(C.formatHM(570), '09:30');
  assert.equal(C.formatHM(1440), '24:00');
  assert.equal(C.formatDuration(90), '1h30m');
  assert.equal(C.formatDuration(45), '45m');
  assert.equal(C.formatDuration(120), '2h');
});

test('拖动：平移、改两端、空白处拖出新区间', () => {
  assert.deepEqual(C.moveRange(540, 600, 22), { start: 555, end: 615 });
  assert.deepEqual(C.moveRange(540, 600, -9999), { start: 0, end: 60 });
  assert.deepEqual(C.moveRange(540, 600, 9999), { start: 1380, end: 1440 });
  assert.deepEqual(C.resizeStart(540, 600, 700), { start: 585, end: 600 });
  assert.deepEqual(C.resizeEnd(540, 600, 500), { start: 540, end: 555 });
  assert.deepEqual(C.resizeEnd(540, 600, 2000), { start: 540, end: 1440 });
  assert.deepEqual(C.rangeFromDrag(700, 610), { start: 615, end: 705 });
  assert.deepEqual(C.rangeFromDrag(547, 549), { start: 540, end: 600 });
  assert.deepEqual(C.rangeFromDrag(1430, 1431), { start: 1380, end: 1440 });
});

test('日期', () => {
  assert.equal(C.addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(C.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(C.weekStart('2026-11-29'), '2026-11-23'); // 周日 → 本周一
  assert.equal(C.weekStart('2026-11-23'), '2026-11-23');
  assert.equal(C.weekDays('2026-11-25').length, 7);
  assert.equal(C.weekdayLabel('2026-11-29'), '周日');
  assert.equal(C.dateLabel('2026-11-29'), '11月29日 周日');
  assert.ok(C.isValidDateKey('2026-02-28'));
  assert.ok(!C.isValidDateKey('2026-02-30'));
  assert.ok(!C.isValidDateKey('2026-2-3'));
});

test('状态', () => {
  const now = new Date(2026, 10, 29, 10, 0);
  const t = (date, start, end, done = false) => ({ date, start, end, done });
  assert.equal(C.taskStatus(t('2026-11-29', 540, 660), now), 'active');
  assert.equal(C.taskStatus(t('2026-11-29', 480, 600), now), 'overdue');
  assert.equal(C.taskStatus(t('2026-11-29', 660, 720), now), 'upcoming');
  assert.equal(C.taskStatus(t('2026-11-28', 660, 720), now), 'overdue');
  assert.equal(C.taskStatus(t('2026-11-30', 60, 120), now), 'upcoming');
  assert.equal(C.taskStatus(t('2026-11-28', 660, 720, true), now), 'done');
});

test('泳道与冲突', () => {
  const ts = [
    { id: 'a', date: 'd', start: 540, end: 600, title: 'a' },
    { id: 'b', date: 'd', start: 570, end: 630, title: 'b' },
    { id: 'c', date: 'd', start: 600, end: 660, title: 'c' },
    { id: 'd', date: 'd', start: 700, end: 760, title: 'd' },
  ];
  const { lanes, count } = C.assignLanes(ts);
  assert.equal(count, 2);
  assert.deepEqual([...'abcd'].map((k) => lanes.get(k)), [0, 1, 0, 0]);
  assert.deepEqual([...C.findConflicts(ts)].sort(), ['a', 'b', 'c']);
  assert.equal(C.assignLanes([]).count, 1);
});

test('统计、窗口、默认开始、顺延', () => {
  const ts = [
    { id: 'a', date: '2026-11-29', start: 360, end: 420, done: true, title: 'a' },
    { id: 'b', date: '2026-11-29', start: 600, end: 690, done: false, title: 'b' },
    { id: 'c', date: '2026-11-28', start: 600, end: 690, done: false, title: 'c' },
  ];
  const day = C.tasksOn(ts, '2026-11-29');
  assert.deepEqual(C.summarize(day), { total: 2, done: 1, plannedMin: 150, doneMin: 60 });
  assert.deepEqual(C.viewWindow(day), [360, 1320]); // 默认 9–22，扩到 6 点
  assert.deepEqual(C.viewWindow([]), C.DEFAULT_WINDOW);
  assert.deepEqual(C.viewWindow([{ start: 30, end: 1430 }]), [0, 1440]);
  assert.equal(C.suggestStart(day, '2026-11-30', new Date(2026, 10, 29, 10, 0)), 690);
  assert.equal(C.suggestStart([], '2026-11-30', new Date(2026, 10, 29, 10, 0)), 540);
  assert.equal(C.suggestStart([], '2026-11-29', new Date(2026, 10, 29, 14, 7)), 855);
  const r = C.postponeUnfinished(ts, '2026-11-29');
  assert.equal(r.moved, 1);
  assert.equal(r.tasks.find((t) => t.id === 'b').date, '2026-11-30');
  assert.equal(r.tasks.find((t) => t.id === 'a').date, '2026-11-29');
  assert.equal(r.tasks.find((t) => t.id === 'c').date, '2026-11-28');
});

test('存档解析与合并', () => {
  const good = { id: 'x', title: '写代码', date: '2026-11-29', start: '09:00', end: 600 };
  const r = C.parseState(JSON.stringify({ version: 1, tasks: [good, { title: '' }, { ...good }], settings: { view: 'week', theme: 'evil' } }));
  assert.equal(r.tasks.length, 1);
  assert.equal(r.skipped, 2);
  assert.equal(r.tasks[0].start, 540);
  assert.deepEqual(r.settings, { view: 'week', theme: 'system', fullDay: false, palette: 'morandi' });
  assert.equal(C.parseState({ tasks: [], settings: { palette: 'vivid' } }).settings.palette, 'vivid');
  assert.deepEqual(['工作', '学习', '运动', '生活'].map(C.colorIndex), [1, 2, 3, 4]);
  assert.ok(C.colorIndex('阅读会') >= 5 && C.colorIndex('阅读会') <= 7);
  assert.equal(C.parseState([good]).tasks.length, 1);
  assert.ok(C.parseState('{oops').error);
  assert.ok(C.parseState('{}').error);
  const merged = C.mergeTasks([{ id: 'x', title: 'old' }, { id: 'y' }], [{ id: 'x', title: 'new' }]);
  assert.deepEqual(merged.map((t) => t.title ?? t.id), ['new', 'y']);
  assert.ok(C.colorIndex('工作') >= 1 && C.colorIndex('工作') < C.PALETTE_SIZE);
  assert.equal(C.colorIndex(''), 0);
});

test('三方合并：App 与 agent 同时改', () => {
  const t = (id, title, extra = {}) => ({ id, title, date: '2026-11-30', start: 540, end: 600, category: '', note: '', done: false, ...extra });
  const base = [t('a', 'A'), t('b', 'B'), t('c', 'C'), t('d', 'D')];
  const ours = [t('a', 'A', { done: true }), t('b', 'B'), t('d', 'D2'), t('o', '我方新增')]; // 改 a、删 c、改 d、加 o
  const theirs = [t('a', 'A'), t('b', 'B', { start: 600, end: 660 }), t('c', 'C'), t('t', '对方新增')]; // 改 b、删 d、加 t
  const m = C.mergeThreeWay(base, ours, theirs);
  const byId = Object.fromEntries(m.map((x) => [x.id, x]));
  assert.equal(byId.a.done, true); // 只有我方改 → 取我方
  assert.equal(byId.b.start, 600); // 只有对方改 → 取对方
  assert.equal(byId.c, undefined); // 我方删、对方没动 → 删
  assert.equal(byId.d.title, 'D2'); // 我方改、对方删 → 保留改过的
  assert.ok(byId.o && byId.t); // 两边新增都在
  assert.equal(m.length, 5);
  // 双方都改同一个 → 以 App 为准
  const both = C.mergeThreeWay([t('x', 'X')], [t('x', '我改')], [t('x', '它改')]);
  assert.equal(both[0].title, '我改');
  // 我方没有未同步的改动 → 结果就是对方
  assert.ok(C.sameTaskList(C.mergeThreeWay(base, base, theirs), theirs));
  assert.ok(!C.sameTaskList(base, theirs));
});

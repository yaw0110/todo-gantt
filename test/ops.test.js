import test from 'node:test';
import assert from 'node:assert/strict';
import { addTask, findTask, listTasks, postpone, removeBatch, removeTask, runReport, updateTask } from '../src/domain/ops.js';
import { parseDateText } from '../src/domain/nlp.js';

const now = new Date(2026, 10, 30, 10, 0); // 周一
const pick = (t) => ({ title: t.title, date: t.date, start: t.start, end: t.end, category: t.category });

test('日期词', () => {
  assert.equal(parseDateText('today', now), '2026-11-30');
  assert.equal(parseDateText('tomorrow', now), '2026-12-01');
  assert.equal(parseDateText('明天', now), '2026-12-01');
  assert.equal(parseDateText('周三', now), '2026-12-02');
  assert.equal(parseDateText('下周一', now), '2026-12-07');
  assert.equal(parseDateText('12月24号', now), '2026-12-24');
  assert.equal(parseDateText('2026-12-05', now), '2026-12-05');
  assert.equal(parseDateText('明天 开会', now), null);
  assert.equal(parseDateText('乱写', now), null);
});

test('新建：一句话 / 结构化 / 混合覆盖', () => {
  let r = addTask([], { text: '明天上午10点 和产品开会 一个半小时' }, now);
  assert.deepEqual(pick(r.task), { title: '产品开会', date: '2026-12-01', start: 600, end: 690, category: '工作' });
  r = addTask(r.tasks, { title: '写周报', date: '周三', start: '9:00', duration_minutes: 90 }, now);
  assert.deepEqual(pick(r.task), { title: '写周报', date: '2026-12-02', start: 540, end: 630, category: '工作' });
  // 结构化不给时间：今天接在「现在」之后
  r = addTask(r.tasks, { title: '整理桌面' }, now);
  assert.deepEqual(pick(r.task), { title: '整理桌面', date: '2026-11-30', start: 600, end: 660, category: '' });
  // text + 覆盖开始时间：保持解析出的时长
  r = addTask(r.tasks, { text: '跑步 45分钟', start: '19:00', category: '运动' }, now);
  assert.deepEqual(pick(r.task), { title: '跑步', date: '2026-11-30', start: 1140, end: 1185, category: '运动' });
  assert.equal(r.tasks.length, 4);
  assert.ok(addTask([], {}, now).error);
  assert.ok(addTask([], { title: 'x', date: '火星日' }, now).error);
  assert.ok(addTask([], { title: 'x', start: '25:00' }, now).error);
  assert.ok(addTask([], { title: 'x', start: '10:00', end: '09:00' }, now).error);
});

test('查找、修改、删除、顺延、列表', () => {
  let { tasks } = addTask([], { title: '写周报', date: 'today', start: '9:00', end: '10:00' }, now);
  ({ tasks } = addTask(tasks, { title: '开会', date: 'today', start: '11:00', end: '12:00' }, now));
  ({ tasks } = addTask(tasks, { title: '开会', date: 'tomorrow', start: '11:00', end: '12:00' }, now));
  const id = tasks[0].id;
  assert.equal(findTask(tasks, id.slice(0, 6)).task.id, id);
  assert.equal(findTask(tasks, '写周报').task.id, id);
  assert.match(findTask(tasks, '开会').error, /2 个任务/);
  assert.equal(findTask(tasks, '开会', { date: '2026-12-01' }).task.date, '2026-12-01');
  assert.ok(findTask(tasks, 'abc').error);

  let r = updateTask(tasks, '写周报', { start: '14:00' }, now);
  assert.deepEqual([r.task.start, r.task.end], [840, 900]); // 平移
  r = updateTask(r.tasks, id, { duration_minutes: 30, done: true, note: '发给老板' }, now);
  assert.deepEqual([r.task.start, r.task.end, r.task.done, r.task.note], [840, 870, true, '发给老板']);
  assert.ok(updateTask(r.tasks, id, { title: '  ' }, now).error);
  assert.ok(updateTask(r.tasks, id, { end: '13:00' }, now).error);

  const p = postpone(r.tasks, '2026-11-30');
  assert.equal(p.moved, 1); // 写周报已完成，只顺延今天的「开会」
  assert.equal(listTasks(p.tasks, { date: 'tomorrow' }, now).tasks.length, 2);
  assert.equal(listTasks(p.tasks, { week: true }, now).tasks.length, 3);
  assert.equal(listTasks(p.tasks, { week: true, includeDone: false }, now).tasks.length, 2);
  assert.deepEqual(listTasks(p.tasks, { from: 'today', to: '2026-12-06' }, now).to, '2026-12-06');

  const d = removeTask(p.tasks, id.slice(0, 8));
  assert.equal(d.tasks.length, 2);
  assert.ok(removeTask(d.tasks, id).error);
});

test('批量删除：按时间段 / 整周 / 整天 / ids / 预览', () => {
  let tasks = [];
  const add = (title, date, start, end) => ({ tasks } = addTask(tasks, { title, date, start, end }, now));
  add('早会', 'today', '9:00', '9:30');
  add('写代码', 'today', '10:00', '12:00');
  add('午饭', 'today', '12:00', '13:00');
  add('评审', 'tomorrow', '10:30', '11:00');
  add('跑步', 'tomorrow', '19:00', '20:00');

  let r = removeBatch(tasks, { date: 'today', start: '9:15', end: '12:00', dry_run: true }, now);
  assert.deepEqual(r.removed.map((t) => t.title), ['早会', '写代码']); // 有交集就算；12:00 开始的午饭不算
  assert.equal(r.tasks, tasks); // 预览不改
  r = removeBatch(tasks, { date: 'today', week: true, start: '10:00', end: '11:00' }, now);
  assert.deepEqual(r.removed.map((t) => t.title), ['写代码', '评审']);
  assert.equal(r.tasks.length, 3);
  r = removeBatch(tasks, { date: 'tomorrow', whole_day: true }, now);
  assert.deepEqual(r.removed.map((t) => t.title), ['评审', '跑步']);
  r = removeBatch(tasks, { ids: ['早会', tasks[2].id.slice(0, 6)] }, now);
  assert.deepEqual(r.removed.map((t) => t.title), ['早会', '午饭']);
  assert.ok(removeBatch(tasks, { date: 'today' }, now).error); // 不给时段也不给 whole_day：拒绝
  assert.ok(removeBatch(tasks, { ids: ['不存在'] }, now).error);
  assert.equal(removeBatch(tasks, { date: 'today', start: '21:00', end: '22:00' }, now).removed.length, 0);
});

test('报表参数：周期 / 日期 / 区间，错误走 error 不抛异常', () => {
  const tasks = addTask([], { title: '写方案', date: '2026-11-30', start: '9:00', end: '10:00' }, now).tasks;
  const week = runReport(tasks, { period: 'week', date: '2026-12-02' }, now);
  assert.equal(week.report.range.from, '2026-11-30');
  assert.equal(week.report.totals.tasks, 1);
  assert.equal(runReport(tasks, { period: 'nope' }, now).report.range.days, 7); // 周期不认识就按本周
  assert.equal(runReport(tasks, { from: '2026-11-30' }, now).report.range.days, 1);
  assert.equal(runReport(tasks, { from: 'today', to: '2026-12-06' }, now).report.range.days, 7);
  assert.match(runReport(tasks, { date: '乱写' }, now).error, /看不懂日期/);
  assert.match(runReport(tasks, { from: '乱写' }, now).error, /日期看不懂/);
  assert.ok(runReport(tasks, { from: '2026-12-02', to: '2026-12-01' }, now).error);
});

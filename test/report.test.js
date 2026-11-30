import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, reportMarkdown, reportRange, shiftRange } from '../src/domain/report.js';

const now = new Date(2026, 10, 30, 12, 0); // 周一中午
const T = (id, date, start, end, category, done, source) => ({ id, title: id, date, start, end, category, note: '', done, createdAt: 1, source });
const tasks = [
  T('早会', '2026-11-30', 540, 570, '工作', true, 'app'),
  T('写代码', '2026-11-30', 600, 720, '工作', false, 'mcp'), // 10–12 点，已过时
  T('健身', '2026-11-30', 1140, 1200, '运动', false, 'cli'), // 晚上，未开始
  T('读书', '2026-12-01', 1260, 1320, '学习', true, 'app'),
  T('上周的', '2026-11-25', 540, 600, '工作', true, 'app'), // 上一周期
  T('上周的2', '2026-11-26', 540, 600, '工作', false, 'app'),
];

test('报表范围', () => {
  assert.deepEqual(reportRange('week', '2026-12-02'), { from: '2026-11-30', to: '2026-12-06', label: '11月30日 起的一周' });
  assert.equal(reportRange('month', '2026-02-10').to, '2026-02-28');
  assert.deepEqual([reportRange('last7', '2026-11-30').from, reportRange('last30', '2026-11-30').from], ['2026-11-24', '2026-11-01']);
  assert.equal(shiftRange('week', '2026-11-30', -1), '2026-11-23');
  assert.equal(shiftRange('month', '2026-01-31', 1), '2026-02-01');
});

test('统计', () => {
  const r = buildReport(tasks, { from: '2026-11-30', to: '2026-12-06', now });
  assert.equal(r.range.days, 7);
  assert.deepEqual(
    { tasks: r.totals.tasks, done: r.totals.done, planned: r.totals.plannedMin, doneMin: r.totals.doneMin, rate: r.totals.completionRate, overdue: r.totals.overdue, active: r.totals.activeDays },
    { tasks: 4, done: 2, planned: 270, doneMin: 90, rate: 50, overdue: 1, active: 2 },
  );
  assert.deepEqual(r.byCategory.map((c) => [c.category, c.plannedMin, c.share]), [['工作', 150, 56], ['运动', 60, 22], ['学习', 60, 22]]);
  assert.equal(r.byDay.length, 7);
  assert.equal(r.byDay[0].tasks, 3);
  assert.equal(r.byHour[10], 60);
  assert.equal(r.byHour[9], 30); // 9 点这一小时只有早会 9:00–9:30
  assert.deepEqual(r.busiestHours.map((b) => b.hour), [10, 11, 19]);
  assert.deepEqual(r.bySource.agent.via, { cli: 1, mcp: 1, api: 0 });
  assert.equal(r.bySource.app.tasks, 2);
  assert.deepEqual(r.overdue.map((t) => t.title), ['写代码']);
  assert.equal(r.previous.tasks, 2);
  assert.ok(r.insights.some((s) => s.includes('工作')));
  assert.ok(r.insights.some((s) => s.includes('agent 写入 2 项')));
  const md = reportMarkdown(r);
  assert.match(md, /^# 时段待办报表/);
  assert.match(md, /\| 工作 \| 2 \| 50% \|/);
});

test('空范围与非法范围', () => {
  const r = buildReport([], { from: '2026-11-30', to: '2026-11-30', now });
  assert.deepEqual(r.insights, ['这段时间没有安排任务。']);
  assert.throws(() => buildReport([], { from: '2026-12-02', to: '2026-12-01' }));
  // 没有 source 的旧数据按 App 算
  const old = buildReport([{ ...T('x', '2026-11-30', 540, 600, '', false), source: undefined }], { from: '2026-11-30', to: '2026-11-30', now });
  assert.equal(old.bySource.app.tasks, 1);
});

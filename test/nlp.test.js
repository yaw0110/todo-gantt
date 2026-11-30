import test from 'node:test';
import assert from 'node:assert/strict';
import { cnToNumber, inferCategory, parseQuickAdd } from '../src/domain/nlp.js';

// 2026-11-29 是周日，现在 10:00；当前选中的日期也是今天
const now = new Date(2026, 10, 29, 10, 0);
const q = (text, extra = {}) => parseQuickAdd(text, { now, baseDate: '2026-11-29', startFor: () => 600, ...extra });
const pick = (r) => (r.error ? r : { title: r.title, date: r.date, start: r.start, end: r.end, category: r.category });
const T = (title, date, start, end, category = '') => ({ title, date, start, end, category });
const today = '2026-11-29';

test('中文数字', () => {
  assert.equal(cnToNumber('十'), 10);
  assert.equal(cnToNumber('十五'), 15);
  assert.equal(cnToNumber('二十三'), 23);
  assert.equal(cnToNumber('两'), 2);
  assert.equal(cnToNumber('零五'), 5);
  assert.equal(cnToNumber('十十'), null);
});

const cases = [
  ['9:00-10:30 写周报 #工作', T('写周报', today, 540, 630, '工作')],
  ['明天上午10点和产品开会一个半小时', T('产品开会', '2026-11-30', 600, 690, '工作')],
  ['周三下午3-5点 评审', T('评审', '2026-12-02', 900, 1020, '工作')],
  ['晚上八点到十点 看书', T('看书', today, 1200, 1320, '学习')],
  ['3点开会', T('开会', today, 900, 960, '工作')],
  ['6点 起床', T('起床', today, 360, 420)],
  ['下午两点半 健身 45分钟', T('健身', today, 870, 915, '运动')],
  ['半小时后 给妈妈打电话', T('给妈妈打电话', today, 630, 690, '生活')],
  ['写代码到11点', T('写代码', today, 600, 660, '工作')],
  ['读书 1.5h', T('读书', today, 600, 690, '学习')],
  ['11月30号 9.30-11.00 面试', T('面试', '2026-11-30', 570, 660, '工作')],
  ['今晚8点 复盘', T('复盘', today, 1200, 1260, '工作')],
  ['十点十五 站会', T('站会', today, 615, 675, '工作')],
  ['下周一 早上9点 例会 #团队', T('例会', '2026-11-30', 540, 600, '团队')],
  ['整理 2024-2025 规划', T('整理 2024-2025 规划', today, 600, 660)],
  ['11-1 午休', T('午休', today, 660, 780, '生活')],
  ['中午12点到1点半 午饭', T('午饭', today, 720, 810, '生活')],
  ['凌晨1点 发版', T('发版', today, 60, 120)],
  ['9点到10点半 开会', T('开会', today, 540, 630, '工作')],
  ['从9点到11点 写方案', T('写方案', today, 540, 660, '工作')],
  ['一刻钟 冥想', T('冥想', today, 600, 615)],
  ['下午 写方案', T('写方案', today, 840, 900, '工作')],
  ['2026-12-05 搬家', T('搬家', '2026-12-05', 600, 660)],
  ['12/24 晚上7点 聚餐', T('聚餐', '2026-12-24', 1140, 1200, '生活')],
  ['现在 整理桌面', T('整理桌面', today, 600, 660)],
  ['23:30 睡前阅读 2h', T('睡前阅读', today, 1410, 1440, '学习')],
  ['开会 两个小时 #工作', T('开会', today, 600, 720, '工作')],
  ['周日 跑步5公里', T('跑步5公里', today, 600, 660, '运动')],
  ['后天 10:00 体检 1小时30分钟', T('体检', '2026-12-01', 600, 690)],
  ['明早7点半 晨跑 30m', T('晨跑', '2026-11-30', 450, 480, '运动')],
  ['14:00 健身 45m #运动', T('健身', today, 840, 885, '运动')],
  ['下午5点半-6点 买菜 #生活', T('买菜', today, 1050, 1080, '生活')],
  ['１０：３０ 看３集美剧', T('看3集美剧', today, 630, 690)],
];

for (const [text, want] of cases) {
  test(`解析：${text}`, () => assert.deepEqual(pick(q(text)), want));
}

test('没写日期落在当前选中的那天；没写时间用 startFor', () => {
  const r = q('写总结', { baseDate: '2026-12-10', startFor: (d) => (d === '2026-12-10' ? 780 : 0) });
  assert.deepEqual(pick(r), T('写总结', '2026-12-10', 780, 840));
  assert.equal(r.dateGiven, false);
  assert.equal(r.timeGiven, false);
  assert.equal(r.categoryInferred, true);
});

test('出错', () => {
  assert.ok(q('').error);
  assert.ok(q('明天10点').error);
  assert.ok(q('   ').error);
});

test('分类推断', () => {
  assert.equal(inferCategory('需求评审'), '工作');
  assert.equal(inferCategory('背单词'), '学习');
  assert.equal(inferCategory('吃个饭'), '');
  assert.equal(inferCategory('午饭'), '生活');
});

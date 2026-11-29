// 自绘月历：弹出 / 翻月 / 选中收起 / 点外面、Esc、再点收起 / 今天 / 编辑框里选日期
// 由 test/e2e/run.mjs 调用：传入已启动的 browser、页面地址 base 和断言函数 ok。
export default async function run({ browser, base, ok }) {
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1120, height: 720 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(2026, 10, 30, 15, 20) });
  await page.goto(`${base}/?demo`);
  await page.waitForSelector('.gantt');
  const cal = page.locator('.cal');
  await page.click('#titleBtn');
  ok(await cal.count() === 1, '点日期标题弹出月历');
  ok(await page.locator('.cal-head b').innerText() === '11月2026', '显示当月');
  ok(await page.locator('.cal-d.sel').innerText() === '30' && await page.locator('.cal-d.has').count() >= 1, '选中今天、有任务的日子带点');
  await page.click('.cal-head [aria-label=下个月]');
  ok(await page.locator('.cal-head b').innerText() === '12月2026' && await cal.count() === 1, '翻到下个月，月历不收');
  await page.locator('.cal-d:not(.out)', { hasText: /^3$/ }).click();
  ok(await cal.count() === 0, '选日期后月历收起');
  ok(await page.locator('#dayTitle').innerText() === '12月3日', '跳到 12月3日');
  await page.click('#titleBtn');
  await page.mouse.click(900, 600);
  ok(await cal.count() === 0, '点外面收起');
  await page.click('#titleBtn');
  await page.keyboard.press('Escape');
  ok(await cal.count() === 0, 'Esc 收起');
  await page.click('#titleBtn');
  await page.click('#titleBtn');
  ok(await cal.count() === 0, '再点标题收起');
  await page.click('#titleBtn');
  await page.click('.cal-today');
  ok(await cal.count() === 0 && (await page.locator('#dayTitle').innerText()) === '11月30日', '「今天」回到今天并收起');
  // 编辑框里的日期
  const row = page.locator('#list .item', { hasText: '健身' });
  await row.hover(); await row.locator('.item-edit').click();
  ok(await page.locator('#editDateBtn').innerText() === '11月30日 周一', '编辑框显示日期');
  await page.click('#editDateBtn');
  ok(await page.locator('#editor .cal').count() === 1, '编辑框里弹出月历');
  await page.keyboard.press('Escape');
  ok(await page.locator('#editor .cal').count() === 0 && await page.locator('#editor').evaluate((d) => d.open), 'Esc 只收月历，编辑框还在');
  await page.click('#editDateBtn');
  await page.locator('#editor .cal-d:not(.out)', { hasText: /^1$/ }).first().click();
  ok(await page.locator('#editor .cal').count() === 0 && (await page.locator('#editDateBtn').innerText()) === '11月1日 周日', '选完收起并回填');
  await page.click('#editor button[type=submit]');
  ok(await page.locator('#dayTitle').innerText() === '11月1日', '保存后任务移到 11月1日');
  ok(await page.locator('#list .item', { hasText: '健身' }).count() === 1, '那天能看到这个任务');
  ok(errors.length === 0, `无报错 ${errors.join('|')}`);
}

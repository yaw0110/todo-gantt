// 界面主流程：一句话添加、切换完成、编辑、拖动、撤销、拖出新建、删除、框选批量删除、⋯ 菜单、周视图、刷新、手机宽度
// 由 test/e2e/run.mjs 调用：传入已启动的 browser、页面地址 base 和断言函数 ok。
export default async function run({ browser, base, ok }) {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1120, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: new Date(2026, 10, 30, 15, 20) });
  await page.goto(`${base}/?demo`);
  await page.waitForSelector('.gantt');
  const row = (t) => page.locator('.gantt .g-row[data-id]', { hasText: t });
  const rows = () => page.locator('.gantt.day .g-row[data-id]').count();
  const item = (t) => page.locator('#list .item', { hasText: t });
  const done = async (t) => (await item(t).locator('.ck').getAttribute('aria-checked')) === 'true';
  const when = async (t) => row(t).locator('small .when').innerText();
  const win = await page.locator('.gantt .g-axis').evaluate((el) => [+el.dataset.lo, +el.dataset.hi]);
  const ax = await page.locator('.gantt .g-axis').boundingBox();
  const xOf = (m) => ax.x + ((m - win[0]) / (win[1] - win[0])) * ax.width;
  const ppm = ax.width / (win[1] - win[0]);

  ok(await rows() === 8, '示例 8 项');
  // 一句话添加
  await page.fill('#quickInput', '下午5点半-6点 买菜 #生活');
  ok((await page.locator('#quickPreview').innerText()).includes('17:30–18:00'), '输入时预览');
  await page.press('#quickInput', 'Enter');
  ok(await when('买菜') === '17:30–18:00', '回车添加');
  // 单击左列切换完成
  await row('代码 Review').locator('.g-label-text').click();
  ok(await done('代码 Review'), '单击甘特图左列 → 已完成');
  await item('代码 Review').click();
  ok(!(await done('代码 Review')), '单击侧栏清单 → 未完成');
  // ✎ 编辑
  await item('健身').hover();
  await item('健身').locator('.item-edit').click();
  ok(await page.locator('#editor').evaluate((d) => d.open) && !(await done('健身')), '✎ 打开编辑且不改状态');
  await page.click('#cancelBtn');
  // 拖动平移 + 改时长 + 撤销
  const b = await row('英语听力').locator('.g-bar').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 60 * ppm, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
  ok(await when('英语听力') === '17:30–18:15', '拖动平移 1 小时');
  const b2 = await row('读书').locator('.g-bar').boundingBox();
  await page.mouse.move(b2.x + 2, b2.y + b2.height / 2); await page.mouse.down();
  await page.mouse.move(b2.x + 2 - 30 * ppm, b2.y + b2.height / 2, { steps: 6 }); await page.mouse.up();
  ok(await when('读书') === '20:30–22:00', '拖左端改开始');
  await page.keyboard.press('Meta+z');
  ok(await when('读书') === '21:00–22:00', '⌘Z 撤销');
  // 点条编辑
  await row('需求评审会').locator('.g-bar').click();
  ok(await page.locator('#editor').evaluate((d) => d.open), '点条打开编辑');
  await page.click('#cancelBtn');
  // 空白处拖出新建
  const nt = await page.locator('.g-track-new').boundingBox();
  await page.mouse.move(xOf(12 * 60), nt.y + nt.height / 2); await page.mouse.down();
  await page.mouse.move(xOf(13 * 60 + 30), nt.y + nt.height / 2, { steps: 8 }); await page.mouse.up();
  ok(await page.inputValue('#editorForm [name=start]') === '12:00' && await page.inputValue('#editorForm [name=end]') === '13:30', '拖出 12:00–13:30');
  await page.fill('#editorForm [name=title]', '午饭');
  await page.click('#editorForm button[type=submit]');
  ok(await rows() === 10, '保存新建');
  // 编辑框删除 + 撤销
  await item('买菜').hover(); await item('买菜').locator('.item-edit').click();
  await page.click('#deleteBtn');
  ok(await rows() === 9 && (await page.locator('#toast span').innerText()).includes('已删除'), '删除');
  await page.click('#toast button');
  ok(await rows() === 10, '撤销删除');
  // 时间轴框选批量删除
  const y = ax.y + ax.height / 2;
  await page.mouse.move(xOf(615), y); await page.mouse.down(); await page.mouse.move(xOf(765), y, { steps: 6 }); await page.mouse.up();
  ok((await page.locator('#selInfo').innerText()).includes('4 项'), '框选 10:15–12:45 选中 4 项（含新加的午饭）');
  await page.click('#selDelete');
  ok(await rows() === 6, '批量删除');
  await page.keyboard.press('Meta+z');
  ok(await rows() === 10, '撤销批量删除');
  await page.mouse.move(xOf(1140), y); await page.mouse.down(); await page.mouse.move(xOf(1320), y, { steps: 6 }); await page.mouse.up();
  await page.keyboard.press('Enter');
  ok(await rows() === 8 && await page.locator('#selBar').isHidden(), '框选 19:00–22:00 后回车直接删除');
  await page.keyboard.press('Meta+z');
  await page.fill('#quickInput', '');
  await page.mouse.move(xOf(1140), y); await page.mouse.down(); await page.mouse.move(xOf(1320), y, { steps: 6 }); await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  ok(await rows() === 10, 'Esc 取消后回车不删');
  // 更多菜单
  await page.click('#moreBtn');
  ok(await page.locator('#moreMenu').isVisible(), '打开 ⋯ 菜单');
  await page.selectOption('#paletteSel', 'vivid');
  ok(await page.evaluate(() => document.documentElement.dataset.palette) === 'vivid', '切换配色');
  await page.click('#postponeBtn');
  ok((await page.locator('#toast span').innerText()).includes('顺延'), '顺延未完成');
  ok(await page.locator('#moreMenu').isHidden(), '点菜单项后菜单收起');
  await page.keyboard.press('Meta+z');
  // 周视图 → 点某天回日视图
  await page.click('[data-view=week]');
  ok(await page.locator('.gantt.week').count() === 1, '周视图');
  await page.locator('.g-day', { hasText: '周三' }).click();
  ok(await page.locator('.gantt.day').count() === 1 && (await page.locator('#dayTitle').innerText()) === '12月2日', '点周三进入那天');
  await page.click('#todayBtn');
  // 报表视图
  await page.click('[data-view=report]');
  ok(await page.locator('.report .rp-kpi').count() === 4 && (await page.locator('#daySub').innerText()).startsWith('报表'), '报表视图：指标卡与标题');
  ok((await page.locator('.rp-insights li').count()) >= 3, '报表视图：有结论');
  await page.locator('.rp-period button', { hasText: '本月' }).click();
  ok((await page.locator('#dayTitle').innerText()).endsWith('11月30日'), '报表视图：切到本月');
  await page.locator('.rp-period button', { hasText: '本周' }).click();
  await page.locator('.rp-day').first().click();
  ok(await page.locator('.gantt.day').count() === 1, '报表视图：点某天进入日视图');
  await page.click('#todayBtn').catch(() => {});
  // 刷新后数据还在
  await page.reload();
  await page.waitForSelector('.gantt');
  ok(await rows() === 10, '刷新后数据保留');
  // 外部写入（CLI / MCP 改了数据文件，原生层调 externalUpdate）
  const injected = await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('todo-gantt:v1'));
    state.tasks.push({ id: 'ext-1', title: '外部加的任务', date: state.tasks[0].date, start: 1200, end: 1260, category: '工作', note: '', done: false, createdAt: 1 });
    window.todoApp.externalUpdate(JSON.stringify(state));
    return state.tasks.length;
  });
  ok(await rows() === injected && (await page.locator('#toast span').innerText()).includes('外部写入：新增 1'), '外部写入后自动刷新并提示');
  await page.keyboard.press('Meta+z');
  ok(await rows() === injected - 1, '外部写入可撤销');
  // 外部写入时 App 里还有没写进文件的改动：三方合并，两边都不丢，并写回
  const before = await rows();
  const snap = await page.evaluate(() => {
    const base = localStorage.getItem('todo-gantt:v1');
    const theirs = JSON.parse(base);
    theirs.tasks.push({ id: 'ext-2', title: '外部新任务', date: theirs.tasks[0].date, start: 1260, end: 1300, category: '', note: '', done: false, createdAt: 1 });
    return { base, theirs: JSON.stringify(theirs) };
  });
  await item('读书').click(); // App 里的改动（发生在 base 之后）
  await page.evaluate(({ base, theirs }) => window.todoApp.externalUpdate(theirs, base, true), snap);
  ok(await done('读书') && await rows() === before + 1, '三方合并：App 的改动和外部新增都在');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('todo-gantt:v1')).tasks);
  ok(saved.some((t) => t.id === 'ext-2') && saved.find((t) => t.title === '读书').done, '三方合并：结果已写回');
  await page.keyboard.press('Meta+z');
  await item('读书').click();
  // 菜单 ⌘Z（smartUndo）：输入框里撤销文字，其它时候撤销任务
  await item('健身').click();
  ok(await done('健身'), '先把健身标完成');
  await page.evaluate(() => window.todoApp.smartUndo());
  ok(!(await done('健身')), '菜单撤销：撤销任务改动');
  await page.fill('#quickInput', '');
  await page.type('#quickInput', 'abc');
  await page.evaluate(() => window.todoApp.smartUndo());
  ok((await page.inputValue('#quickInput')) !== 'abc', '菜单撤销：输入框里撤销文字');
  await page.fill('#quickInput', '');
  // 手机宽度不横向撑开
  const m = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const mp = await m.newPage();
  await mp.goto(`${base}/?demo`);
  await mp.waitForSelector('.gantt');
  const [sw, iw] = await mp.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  ok(sw <= iw, `400px 宽无横向滚动（${sw}/${iw}）`);
  ok(errors.length === 0, `无报错 ${errors.join(' | ')}`);
}

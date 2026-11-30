// 服务模式：登录、页面写入落到服务的数据文件、agent 写入经 SSE 推到页面、两边同时改都保留、报表
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../src/node/server.js';
import { mutate, readState } from '../../src/node/datafile.js';
import { addTask, updateTask } from '../../src/domain/ops.js';

export default async function run({ browser, ok }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-e2e-server-'));
  const file = path.join(dir, 'data.json');
  const server = startServer({ env: { TODO_GANTT_DATA_DIR: dir, TODO_GANTT_TOKEN: 'e2e-token' }, port: 0, host: '127.0.0.1', log: () => {} });
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1120, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(`${base}/`);
    ok(page.url().endsWith('/login'), '没登录先到登录页');
    await page.fill('input[name=token]', 'wrong');
    await page.click('button');
    ok((await page.content()).includes('口令不对'), '口令错误有提示');
    await page.fill('input[name=token]', 'e2e-token');
    await page.click('button');
    await page.waitForSelector('.gantt');
    ok(await page.evaluate(() => document.documentElement.classList.contains('server')), '登录后进入服务模式');

    await page.fill('#quickInput', '今天下午3点 写方案 #工作');
    await page.press('#quickInput', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 1);
    await page.waitForTimeout(300);
    ok(readState(file).tasks.some((t) => t.title === '写方案' && t.source === 'app'), '页面添加的任务写进服务的数据文件');

    mutate(file, (ts) => addTask(ts, { title: 'agent 加的', start: '20:00', end: '21:00', source: 'mcp' }));
    await page.waitForFunction(() => [...document.querySelectorAll('#list .item')].some((li) => li.textContent.includes('agent 加的')), null, { timeout: 5000 });
    ok((await page.locator('#toast span').innerText()).includes('外部写入'), 'agent 写入经推送出现在页面并提示');

    // 同时改：agent 改「写方案」的备注，紧接着页面把「agent 加的」标完成
    const id = readState(file).tasks.find((t) => t.title === '写方案').id;
    mutate(file, (ts) => updateTask(ts, id, { note: 'agent 补的备注' }));
    await page.locator('#list .item', { hasText: 'agent 加的' }).click();
    await page.waitForTimeout(1200);
    const after = readState(file).tasks;
    ok(after.find((t) => t.title === '写方案')?.note === 'agent 补的备注' && after.find((t) => t.title === 'agent 加的')?.done === true, '两边同时改：备注和完成状态都保留');

    await page.reload();
    await page.waitForSelector('.gantt');
    ok(await page.locator('#list .item').count() === 2, '刷新后从服务读回');
    await page.click('[data-view=report]');
    ok((await page.locator('.rp-insights').innerText()).includes('agent'), '服务模式下报表可用');
    ok(errors.length === 0, `无报错 ${errors.join(' | ')}`);
  } finally {
    await ctx.close();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

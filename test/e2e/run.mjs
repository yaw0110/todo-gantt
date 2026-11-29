// 浏览器端到端测试（不在 npm test 里）：起本地静态服务，用 playwright-core 驱动本机 Chrome 跑各套件。
// 用法：PLAYWRIGHT_CORE=<playwright-core 所在目录> npm run e2e
//      找不到 playwright-core 时跳过（退出码 0）并说明。E2E_CHANNEL 可改浏览器渠道（默认 chrome）。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const SUITES = ['ui', 'calendar', 'server'];

async function loadPlaywright() {
  const dir = process.env.PLAYWRIGHT_CORE;
  try {
    return dir ? await import(pathToFileURL(path.join(dir, 'index.mjs')).href) : await import('playwright-core');
  } catch {
    return null;
  }
}

const pw = await loadPlaywright();
if (!pw) {
  console.log('跳过 e2e：找不到 playwright-core。设置 PLAYWRIGHT_CORE=<playwright-core 目录> 后再跑。');
  process.exit(0);
}

const port = 5300 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, 'scripts/serve.js'), String(port)], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch { /* 还没起来 */ }
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await pw.chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'chrome', headless: true });
let passed = 0;
let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '✓' : '✗'} ${msg}`);
  if (cond) passed++;
  else failed++;
};
try {
  for (const name of SUITES) {
    console.log(`\n# ${name}`);
    const { default: run } = await import(`./${name}.mjs`);
    try {
      await run({ browser, base, ok });
    } catch (e) {
      ok(false, `${name} 中断：${e.message.split('\n')[0]}`);
    }
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(`\n${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);

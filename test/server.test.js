import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/node/server.js';
import { mutate } from '../src/node/datafile.js';
import { addTask } from '../src/domain/ops.js';

async function boot(t, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-server-'));
  const server = startServer({ env: { TODO_GANTT_DATA_DIR: dir, TODO_GANTT_TOKEN: 'secret-token', ...env }, port: 0, host: '127.0.0.1', version: 'test', log: () => {} });
  await new Promise((r) => server.once('listening', r));
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = { authorization: 'Bearer secret-token' };
  const req = (p, opts = {}) => fetch(base + p, { ...opts, headers: { ...auth, ...(opts.headers ?? {}) } });
  return { dir, base, req, file: path.join(dir, 'data.json') };
}

test('鉴权：健康检查公开，其它要口令；登录写 cookie', async (t) => {
  const { base } = await boot(t);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  for (const pub of ['/manifest.webmanifest', '/sw.js', '/icons/icon-192.png']) assert.equal((await fetch(base + pub)).status, 200, pub);
  assert.equal((await fetch(`${base}/icons/../package.json`)).status, 401);
  assert.equal((await fetch(`${base}/api/state`)).status, 401);
  assert.equal((await fetch(`${base}/api/state`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
  const home = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(home.status, 303);
  assert.equal(home.headers.get('location'), 'login');
  const bad = await fetch(`${base}/login`, { method: 'POST', body: 'token=nope', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(bad.status, 401);
  const good = await fetch(`${base}/login`, { method: 'POST', body: 'token=secret-token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
  assert.equal(good.status, 303);
  const cookie = good.headers.get('set-cookie').split(';')[0];
  assert.match(good.headers.get('set-cookie'), /HttpOnly/);
  assert.doesNotMatch(good.headers.get('set-cookie'), /Secure/); // 纯 http 访问时不带 Secure，否则浏览器不存
  const viaProxy = await fetch(`${base}/login`, { method: 'POST', body: 'token=secret-token', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-proto': 'https' }, redirect: 'manual' });
  assert.match(viaProxy.headers.get('set-cookie'), /; Secure/); // 在 HTTPS 代理后面就带上
  const page = await fetch(`${base}/`, { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(await page.text(), /window\.__TODO_GANTT_SERVER__ = \{"text":null/);
});

test('没设口令时生成一个并存进数据目录，重启沿用', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-server-'));
  const logs = [];
  const s1 = startServer({ env: { TODO_GANTT_DATA_DIR: dir }, port: 0, host: '127.0.0.1', log: (m) => logs.push(m) });
  await new Promise((r) => s1.once('listening', r));
  const token = fs.readFileSync(path.join(dir, 'server-token'), 'utf8').trim();
  assert.ok(token.length >= 20 && logs.some((m) => m.includes(token)));
  const ok = await fetch(`http://127.0.0.1:${s1.address().port}/api/state`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(ok.status, 200);
  await new Promise((r) => s1.close(r));
  const s2 = startServer({ env: { TODO_GANTT_DATA_DIR: dir }, port: 0, host: '127.0.0.1', log: () => {} });
  await new Promise((r) => s2.once('listening', r));
  t.after(() => new Promise((r) => s2.close(r)));
  assert.equal((await fetch(`http://127.0.0.1:${s2.address().port}/api/state`, { headers: { authorization: `Bearer ${token}` } })).status, 200);
});

test('整份读写：版本号比对，被别人改过返回 409', async (t) => {
  const { req, file } = await boot(t);
  const s0 = await (await req('/api/state')).json();
  assert.equal(s0.text, null);
  const doc = (titles) => JSON.stringify({ version: 1, tasks: titles.map((title, i) => ({ id: `id${i}`, title, date: '2026-11-30', start: 540, end: 600 })), settings: {} });
  let r = await req('/api/state', { method: 'PUT', body: JSON.stringify({ text: doc(['a']), baseRev: s0.rev }) });
  assert.equal(r.status, 200);
  const { rev } = await r.json();
  // agent 在这之后写了一笔
  mutate(file, (ts) => addTask(ts, { title: 'agent 写的', source: 'mcp' }));
  r = await req('/api/state', { method: 'PUT', body: JSON.stringify({ text: doc(['a', 'b']), baseRev: rev }) });
  assert.equal(r.status, 409);
  const latest = await r.json();
  assert.match(latest.text, /agent 写的/);
  assert.notEqual(latest.rev, rev);
  // 坏内容拒收
  r = await req('/api/state', { method: 'PUT', body: JSON.stringify({ text: '{坏', baseRev: latest.rev }) });
  assert.equal(r.status, 400);
  assert.match(fs.readFileSync(file, 'utf8'), /agent 写的/);
});

test('任务、报表、远程 MCP', async (t) => {
  const { req, file } = await boot(t);
  let r = await req('/api/tasks', { method: 'POST', body: JSON.stringify({ text: '今天上午10点 写方案 #工作' }) });
  assert.equal(r.status, 201);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).tasks[0].source, 'api');
  r = await req('/api/tasks?date=today');
  assert.equal((await r.json()).tasks.length, 1);
  r = await req('/api/report?format=md');
  assert.match(await r.text(), /^# 时段待办报表/);
  r = await req('/api/report?period=month');
  assert.equal((await r.json()).bySource.agent.via.api, 1);
  assert.equal((await req('/api/report?date=乱写')).status, 400); // 以前会抛 500
  assert.equal((await req('/api/report?from=2026-12-02&to=2026-12-01')).status, 400);
  const rpc = async (body) => (await req('/mcp', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })).json();
  const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.serverInfo.name, 'todo-gantt');
  assert.equal((await req('/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })).status, 202);
  const batch = await rpc([{ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'add_task', arguments: { title: '远程 agent 加的' } } }]);
  assert.ok(batch[0].result.tools.some((x) => x.name === 'get_report'));
  assert.ok(!batch[1].result.isError);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).tasks.length, 2);
  assert.equal((await req('/mcp')).status, 405);
});

test('静态文件：只给浏览器那两层（web、domain），node 层和越界路径一律 404', async (t) => {
  const { req } = await boot(t);
  assert.equal((await req('/src/web/app.js')).status, 200);
  assert.equal((await req('/src/web/ui/chart.js')).status, 200);
  assert.equal((await req('/src/domain/task.js')).status, 200);
  assert.equal((await req('/src/web/styles.css')).headers.get('content-type'), 'text/css; charset=utf-8');
  for (const p of ['/src/node/datafile.js', '/src/node/mcp.js', '/src/node/server.js', '/bin/todo-gantt.js', '/package.json',
    '/src/web/../node/mcp.js', '/src/web/../../package.json', '/%2e%2e/package.json', '/.git/config', '/Dockerfile']) {
    assert.equal((await req(p)).status, 404, p);
  }
});

test('SSE：数据文件一变就推版本号', async (t) => {
  const { req, file } = await boot(t);
  const ac = new AbortController();
  t.after(() => ac.abort());
  const res = await req('/api/events', { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const nextEvent = async () => {
    while (!buf.includes('\n\n')) buf += dec.decode((await reader.read()).value);
    const i = buf.indexOf('\n\n');
    const ev = buf.slice(0, i);
    buf = buf.slice(i + 2);
    return JSON.parse(ev.split('\n').find((l) => l.startsWith('data: ')).slice(6));
  };
  const first = await nextEvent();
  mutate(file, (ts) => addTask(ts, { title: '变了' }));
  const second = await nextEvent();
  assert.notEqual(first.rev, second.rev);
});

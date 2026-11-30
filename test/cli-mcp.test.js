import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir, listBackups, mutate, readState, restoreBackup } from '../src/node/datafile.js';
import { addTask } from '../src/domain/ops.js';

const bin = fileURLToPath(new URL('../bin/todo-gantt.js', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'todo-gantt-'));

test('datafile：不存在时为空、写入原子、并发写不丢', async () => {
  const dir = tmp();
  const file = path.join(dir, 'data.json');
  assert.deepEqual(readState(file).tasks, []);
  // 10 个进程同时各加一个任务，锁保证一个不丢
  const script = `import('${new URL('../src/node/datafile.js', import.meta.url)}').then(async (d) => {
    const { addTask } = await import('${new URL('../src/domain/ops.js', import.meta.url)}');
    d.mutate(process.argv[1], (ts) => addTask(ts, { title: 'p' + process.pid }));
  })`;
  await Promise.all(Array.from({ length: 10 }, () => new Promise((res) => {
    spawn(process.execPath, ['-e', script, file]).on('exit', res);
  })));
  assert.equal(readState(file).tasks.length, 10);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['backups', 'data.json']); // 没留下锁和临时文件
  assert.equal(listBackups(file).length, 9); // 第一次写之前文件还不存在，之后每次写前各留一份
  // 文件损坏时拒绝写入
  fs.writeFileSync(file, '{oops');
  assert.throws(() => mutate(file, (ts) => addTask(ts, { title: 'x' })), /损坏/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{oops');
});

test('CLI', () => {
  const env = { ...process.env, TODO_GANTT_DATA_DIR: tmp() };
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { env, encoding: 'utf8' });
  let r = run('add', '明天上午10点', '和产品开会', '1小时', '--json');
  assert.equal(r.status, 0, r.stderr);
  const t = JSON.parse(r.stdout);
  assert.deepEqual([t.title, t.start, t.end, t.category], ['产品开会', '10:00', '11:00', '工作']);
  r = run('add', '--title', '写周报', '--date', 'tomorrow', '--start', '9:00', '--duration', '30');
  assert.match(r.stdout, /09:00–09:30/);
  r = run('done', t.id.slice(0, 6));
  assert.match(r.stdout, /已完成/);
  r = run('list', 'tomorrow', '--json');
  const listed = JSON.parse(r.stdout).tasks;
  assert.deepEqual(listed.map((x) => [x.title, x.done]), [['写周报', false], ['产品开会', true]]);
  r = run('update', '写周报', '--start', '15:00');
  assert.match(r.stdout, /15:00–15:30/);
  r = run('rm', '不存在');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /找不到/);
  r = run('parse', '周三下午3-5点 评审');
  assert.match(r.stdout, /15:00–17:00/);
  assert.match(run('help').stdout, /todo-gantt mcp/);

  run('add', '--title', '晚饭', '--date', 'tomorrow', '--start', '18:00', '--end', '19:00');
  r = run('rm', '--date', 'tomorrow', '--start', '08:00', '--end', '18:30', '--dry-run');
  assert.match(r.stdout, /将删除.*3 项/);
  r = run('rm', '--date', 'tomorrow', '--start', '08:00', '--end', '18:30', '--json');
  assert.equal(JSON.parse(r.stdout).removed.length, 3);
  assert.equal(JSON.parse(run('list', 'tomorrow', '--json').stdout).tasks.length, 0);
  r = run('report', 'week', '--date', 'tomorrow');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^# 时段待办报表/);
  assert.equal(JSON.parse(run('report', '--json', '--from', 'tomorrow', '--to', 'tomorrow').stdout).range.days, 1);
  assert.equal(run('report', 'year').status, 1);
  // 自动快照与恢复（放最后：恢复会改数据）
  const snaps = JSON.parse(run('backups', '--json').stdout);
  assert.ok(snaps.length >= 3);
  r = run('restore', snaps[snaps.length - 1].name);
  assert.match(r.stdout, /已用 .* 恢复，共 1 项/);
  assert.equal(run('restore', 'nope.json').status, 1);
});

test('MCP：握手、列工具、增查改删', async (t) => {
  const dir = tmp();
  const child = spawn(process.execPath, [bin, 'mcp'], { env: { ...process.env, TODO_GANTT_DATA_DIR: dir } });
  t.after(() => child.kill()); // 断言失败也要关掉子进程，否则测试挂住
  let buf = '';
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
    }
  });
  let seq = 0;
  const rpc = (method, params) => new Promise((res) => {
    const id = ++seq;
    waiting.set(id, res);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;

  const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(init.result.serverInfo.name, 'todo-gantt');
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const names = (await rpc('tools/list')).result.tools.map((t) => t.name);
  assert.deepEqual(names, ['add_task', 'add_tasks', 'list_tasks', 'update_task', 'complete_task', 'delete_task', 'delete_tasks', 'postpone_unfinished', 'get_report', 'parse_task']);

  let r = await call('add_tasks', { tasks: [
    { title: '写周报', date: 'tomorrow', start: '09:00', end: '10:30', category: '工作' },
    { text: '明天下午2点 需求评审 2小时' },
  ] });
  assert.ok(!r.isError, r.content[0].text);
  assert.equal(readState(path.join(dir, 'data.json')).tasks.length, 2);
  r = await call('add_tasks', { tasks: [{ title: 'ok' }, { title: 'bad', start: '99:00' }] });
  assert.ok(r.isError);
  assert.equal(readState(path.join(dir, 'data.json')).tasks.length, 2); // 整批没写

  r = await call('list_tasks', { date: 'tomorrow' });
  const listed = JSON.parse(r.content[0].text.split('```json\n')[1].split('\n```')[0]);
  assert.deepEqual(listed.map((t) => [t.title, t.start, t.end]), [['写周报', '09:00', '10:30'], ['需求评审', '14:00', '16:00']]);

  r = await call('update_task', { id: '需求评审', start: '15:00' });
  assert.match(r.content[0].text, /15:00–17:00/);
  r = await call('complete_task', { id: listed[0].id });
  assert.match(r.content[0].text, /已完成/);
  r = await call('delete_task', { id: listed[1].id.slice(0, 8) });
  assert.match(r.content[0].text, /已删除/);
  r = await call('get_report', { period: 'week', date: 'tomorrow' });
  assert.ok(!r.isError && /^# 时段待办报表/.test(r.content[0].text) && /agent/.test(r.content[0].text));
  assert.ok(readState(path.join(dir, 'data.json')).tasks.every((t) => t.source === 'mcp'));
  r = await call('parse_task', { text: '下周一晚上8点 复盘' });
  assert.match(r.content[0].text, /20:00–21:00/);
  r = await call('delete_tasks', { date: 'tomorrow', start: '08:00', end: '12:00', dry_run: true });
  assert.match(r.content[0].text, /预览/);
  r = await call('delete_tasks', { date: 'tomorrow' });
  assert.ok(r.isError);
  r = await call('add_tasks', { tasks: Array.from({ length: 101 }, (_, i) => ({ title: `x${i}` })) });
  assert.ok(r.isError && /最多新建 100/.test(r.content[0].text));
  r = await call('delete_task', { id: 'nope' });
  assert.ok(r.isError);
  assert.equal((await rpc('nope/method')).error.code, -32601);

  const left = readState(path.join(dir, 'data.json')).tasks;
  assert.deepEqual(left.map((t) => [t.title, t.done]), [['写周报', true]]);
  child.kill();
});

test('快照：只保留 30 份、可恢复、坏名字拒绝', () => {
  const dir = tmp();
  const file = path.join(dir, 'data.json');
  for (let i = 0; i < 35; i++) mutate(file, (ts) => addTask(ts, { title: `t${i}` }));
  const list = listBackups(file);
  assert.equal(list.length, 30);
  assert.equal(list[0].tasks, 34); // 最新的快照是第 35 次写入前的状态
  const oldest = list[list.length - 1];
  const r = restoreBackup(file, oldest.name);
  assert.equal(r.error, undefined);
  assert.equal(readState(file).tasks.length, oldest.tasks);
  assert.equal(listBackups(file)[0].tasks, 35); // 恢复前也留了快照，恢复本身可以反悔
  assert.ok(restoreBackup(file, '../../etc/passwd').error);
  assert.ok(restoreBackup(file, 'data-nope.json').error);
});

test('数据目录：各系统用各自的习惯位置，环境变量优先', () => {
  assert.equal(dataDir({ TODO_GANTT_DATA_DIR: '/x' }, 'win32', '/h'), '/x');
  assert.equal(dataDir({}, 'darwin', '/Users/a'), path.join('/Users/a', 'Library', 'Application Support', 'TodoGantt'));
  assert.equal(dataDir({ APPDATA: 'C:\\Users\\a\\AppData\\Roaming' }, 'win32', 'C:\\Users\\a'), path.join('C:\\Users\\a\\AppData\\Roaming', 'TodoGantt'));
  assert.equal(dataDir({}, 'win32', '/h'), path.join('/h', 'AppData', 'Roaming', 'TodoGantt'));
  assert.equal(dataDir({ XDG_DATA_HOME: '/xdg' }, 'linux', '/h'), path.join('/xdg', 'TodoGantt'));
  assert.equal(dataDir({}, 'linux', '/h'), path.join('/h', '.local', 'share', 'TodoGantt'));
});

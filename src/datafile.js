// 读写 App 的数据文件（Node 专用）。与 Mac App 共用同一个 data.json；
// 写入走「锁文件 + 临时文件 + rename」，App 监视目录变化后自动刷新界面。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS, parseState, serializeState } from './core.js';

export function dataDir(env = process.env) {
  return env.TODO_GANTT_DATA_DIR || path.join(os.homedir(), 'Library', 'Application Support', 'TodoGantt');
}
export const dataFile = (env = process.env) => path.join(dataDir(env), 'data.json');

export function readState(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { tasks: [], settings: { ...DEFAULT_SETTINGS } };
    throw e;
  }
  const r = parseState(text);
  if (r.error) throw new Error(`数据文件损坏（${r.error}），未做任何修改：${file}`);
  return { tasks: r.tasks, settings: { ...DEFAULT_SETTINGS, ...r.settings } };
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function lock(file) {
  const lf = `${file}.lock`;
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      const fd = fs.openSync(lf, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return () => fs.rmSync(lf, { force: true });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - fs.statSync(lf).mtimeMs > 15000) fs.rmSync(lf, { force: true }); // 上次异常退出留下的锁
      } catch { /* 锁刚好被释放 */ }
      if (Date.now() > deadline) throw new Error(`数据文件正被占用：${lf}`);
      sleep(40);
    }
  }
}

export function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, serializeState(state));
  fs.renameSync(tmp, file);
}

/** 读 → fn(tasks) → 有变化就写回；fn 返回 { tasks, ... } 或 { error } */
export function mutate(file, fn) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const unlock = lock(file);
  try {
    const state = readState(file);
    const r = fn(state.tasks);
    if (!r.error && r.tasks && r.tasks !== state.tasks) writeState(file, { ...state, tasks: r.tasks });
    return r;
  } finally {
    unlock();
  }
}

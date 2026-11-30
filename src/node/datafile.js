// 读写 App 的数据文件（Node 专用）。与 Mac App 共用同一个 data.json；
// 写入走「锁文件 + 临时文件 + rename」，App 监视目录变化后自动刷新界面。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS, parseState, serializeState } from '../domain/state.js';

/**
 * 数据目录：TODO_GANTT_DATA_DIR 优先；否则按各系统的习惯位置——
 *   macOS    ~/Library/Application Support/TodoGantt（和 Mac App 一致）
 *   Windows  %APPDATA%\TodoGantt
 *   Linux    $XDG_DATA_HOME/TodoGantt，默认 ~/.local/share/TodoGantt
 */
export function dataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.TODO_GANTT_DATA_DIR) return env.TODO_GANTT_DATA_DIR;
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'TodoGantt');
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'TodoGantt');
  return path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'TodoGantt');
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

function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, serializeState(state));
  fs.renameSync(tmp, file);
}

const BACKUP_KEEP = 30;
let snapshotSeq = 0;
export const backupDir = (file) => path.join(path.dirname(file), 'backups');

/** 写入前把当前文件留一份快照（backups/data-时间.json），只保留最近 30 份 */
function snapshot(file) {
  if (!fs.existsSync(file)) return;
  const dir = backupDir(file);
  fs.mkdirSync(dir, { recursive: true });
  // 同一毫秒可能写好几次：名字里带进程号和序号，按名字排序即新旧顺序
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  snapshotSeq = (snapshotSeq + 1) % 10000;
  fs.copyFileSync(file, path.join(dir, `data-${stamp}-${String(snapshotSeq).padStart(4, '0')}-${process.pid}.json`));
  const all = listBackups(file);
  for (const old of all.slice(BACKUP_KEEP)) fs.rmSync(path.join(dir, old.name), { force: true });
}

/** 快照列表，新的在前：[{ name, time, tasks }]（tasks 为 null 表示读不出来） */
export function listBackups(file) {
  const dir = backupDir(file);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => /^data-.*\.json$/.test(n))
    .sort()
    .reverse()
    .map((name) => {
      const p = path.join(dir, name);
      let tasks = null;
      try {
        tasks = readState(p).tasks.length;
      } catch { /* 坏快照 */ }
      return { name, time: fs.statSync(p).mtime, tasks };
    });
}

/** 读 → fn(tasks) → 有变化就先快照再写回；fn 返回 { tasks, ... } 或 { error } */
export function mutate(file, fn) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const unlock = lock(file);
  try {
    const state = readState(file);
    const r = fn(state.tasks);
    if (!r.error && r.tasks && r.tasks !== state.tasks) {
      snapshot(file);
      writeState(file, { ...state, tasks: r.tasks });
    }
    return r;
  } finally {
    unlock();
  }
}

/** 用某个快照里的任务替换当前任务（本身也是一次普通写入：先快照、App 里可撤销） */
export function restoreBackup(file, name) {
  if (!/^data-[\w-]+\.json$/.test(name)) return { error: `快照名不对：${name}` };
  const p = path.join(backupDir(file), name);
  if (!fs.existsSync(p)) return { error: `没有这个快照：${name}` };
  const from = readState(p);
  return mutate(file, () => ({ tasks: from.tasks, restored: from.tasks.length }));
}

// ---------- 服务模式：页面整份读写（带版本号的比对写入） ----------

/** 内容版本号：文本的哈希（文件不存在时按空字符串算） */
export const hashText = (text) => createHash('sha256').update(text ?? '').digest('hex').slice(0, 16);

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/**
 * 页面保存：只有文件还是页面上次看到的版本（baseRev）时才写；
 * 被别人（agent、另一台设备）改过就返回 { conflict, text, rev }，由页面三方合并后再存。
 */
export function compareAndWrite(file, text, baseRev) {
  const parsed = parseState(text);
  if (parsed.error) return { error: `内容不是有效的存档：${parsed.error}` };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const unlock = lock(file);
  try {
    const current = readText(file);
    const rev = hashText(current ?? '');
    if (rev !== baseRev) return { conflict: true, text: current, rev };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
    return { rev: hashText(text) };
  } finally {
    unlock();
  }
}

// 状态 + localStorage 持久化 + 撤销栈。storage 可注入，便于测试。
import { DEFAULT_SETTINGS, parseState, serializeState } from './core.js';

export const STORAGE_KEY = 'todo-gantt:v1';
const UNDO_LIMIT = 50;

function safeStorage(storage) {
  return {
    get() {
      try {
        return storage?.getItem(STORAGE_KEY) ?? null;
      } catch {
        return null;
      }
    },
    set(v) {
      try {
        storage?.setItem(STORAGE_KEY, v);
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function createStore(storage = globalThis.localStorage) {
  const io = safeStorage(storage);
  const saved = io.get();
  const parsed = saved ? parseState(saved) : null;
  let state = {
    tasks: parsed && !parsed.error ? parsed.tasks : [],
    settings: { ...DEFAULT_SETTINGS, ...(parsed && !parsed.error ? parsed.settings : {}) },
  };
  const undoStack = [];
  const listeners = new Set();
  let lastSaveOk = true;

  const persist = () => {
    lastSaveOk = io.set(serializeState(state));
  };
  const emit = () => listeners.forEach((fn) => fn(state));

  return {
    get state() {
      return state;
    },
    get saveOk() {
      return lastSaveOk;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** 改任务列表：mutator(tasks) → 新 tasks。会进撤销栈 */
    commit(mutator) {
      const next = mutator(state.tasks);
      if (next === state.tasks) return;
      undoStack.push(state.tasks);
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      state = { ...state, tasks: next };
      persist();
      emit();
    },
    add(task) {
      this.commit((ts) => [...ts, task]);
    },
    update(id, patch) {
      this.commit((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    },
    remove(id) {
      this.commit((ts) => ts.filter((t) => t.id !== id));
    },
    get canUndo() {
      return undoStack.length > 0;
    },
    undo() {
      if (!undoStack.length) return false;
      state = { ...state, tasks: undoStack.pop() };
      persist();
      emit();
      return true;
    },
    /** 数据文件被外部（CLI / agent）改了：换成新列表，进撤销栈，但不回写（文件里已经是它） */
    replaceTasks(tasks) {
      undoStack.push(state.tasks);
      if (undoStack.length > UNDO_LIMIT) undoStack.shift();
      state = { ...state, tasks };
      emit();
    },
    /** 视图设置，不进撤销栈 */
    setSettings(patch) {
      state = { ...state, settings: { ...state.settings, ...patch } };
      persist();
      emit();
    },
  };
}

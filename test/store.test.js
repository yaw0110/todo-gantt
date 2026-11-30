import test from 'node:test';
import assert from 'node:assert/strict';
import { STORAGE_KEY, createStore } from '../src/web/store.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m };
};
const task = (id) => ({ id, title: id, date: '2026-11-29', start: 540, end: 600, category: '', note: '', done: false, createdAt: 1 });

test('增删改、持久化、撤销', () => {
  const mem = memory();
  const s = createStore(mem);
  let emits = 0;
  s.subscribe(() => emits++);
  s.add(task('a'));
  s.add(task('b'));
  s.update('a', { done: true });
  s.remove('b');
  assert.deepEqual(s.state.tasks.map((t) => [t.id, t.done]), [['a', true]]);
  assert.equal(emits, 4);

  const reloaded = createStore(mem);
  assert.deepEqual(reloaded.state.tasks.map((t) => t.id), ['a']);

  assert.ok(s.undo());
  assert.deepEqual(s.state.tasks.map((t) => t.id), ['a', 'b']);
  s.undo();
  assert.equal(s.state.tasks[0].done, false);
  s.undo();
  s.undo();
  assert.equal(s.state.tasks.length, 0);
  assert.equal(s.undo(), false);

  s.setSettings({ view: 'week' });
  assert.equal(createStore(mem).state.settings.view, 'week');
  assert.equal(s.canUndo, false);
});

test('存储损坏或不可用时照常工作', () => {
  const bad = memory();
  bad.m.set(STORAGE_KEY, '{broken');
  assert.equal(createStore(bad).state.tasks.length, 0);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const s = createStore(throwing);
  s.add(task('a'));
  assert.equal(s.state.tasks.length, 1);
  assert.equal(s.saveOk, false);
  assert.equal(createStore(undefined).state.tasks.length, 0);
});

test('存档损坏时只读保护：不把坏文件覆盖成空', () => {
  const mem = memory();
  mem.m.set(STORAGE_KEY, '{"tasks": [坏掉的');
  const s = createStore(mem);
  assert.equal(s.blocked, true);
  assert.equal(s.saveOk, false);
  s.add(task('a'));
  s.setSettings({ view: 'week' });
  assert.equal(mem.m.get(STORAGE_KEY), '{"tasks": [坏掉的'); // 原样未动
  assert.equal(createStore(memory()).blocked, false);
});

test('replaceTasks：默认不回写，合并后可回写', () => {
  const mem = memory();
  const s = createStore(mem);
  s.add(task('a'));
  const before = mem.m.get(STORAGE_KEY);
  s.replaceTasks([task('b')]);
  assert.equal(mem.m.get(STORAGE_KEY), before);
  s.replaceTasks([task('b'), task('c')], { persist: true });
  assert.deepEqual(JSON.parse(mem.m.get(STORAGE_KEY)).tasks.map((t) => t.id), ['b', 'c']);
  assert.ok(s.undo());
  assert.deepEqual(s.state.tasks.map((t) => t.id), ['b']);
});

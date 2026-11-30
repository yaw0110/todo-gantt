// 架构规则：分层、依赖方向、无环、模块职责。违反时这里失败，而不是靠人记住。
// 分层（只允许向下依赖）：
//   domain  纯逻辑，浏览器和 Node 共用，不碰 DOM / 文件 / 网络
//   web     页面（浏览器 / WKWebView / PWA），只依赖 domain
//   node    文件读写、MCP、服务，只依赖 domain
//   bin     CLI 入口，可依赖 node 和 domain
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    return e.isDirectory() ? walk(rel) : e.name.endsWith('.js') ? [rel] : [];
  });
}
const files = [...walk('src'), 'bin/todo-gantt.js'];
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');

/** 文件 → { local: 仓库内依赖（已解析成仓库路径）, builtin: node: 内置模块, raw: 原始写法 } */
function importsOf(f) {
  const out = { local: [], builtin: [], raw: [] };
  for (const m of read(f).matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+'([^']+)'/g)) {
    const spec = m[1];
    out.raw.push(spec);
    if (spec.startsWith('node:')) out.builtin.push(spec);
    else if (spec.startsWith('.')) out.local.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), spec)));
  }
  return out;
}
const graph = new Map(files.map((f) => [f, importsOf(f)]));
const layerOf = (f) => (f.startsWith('src/domain/') ? 'domain' : f.startsWith('src/web/') ? 'web' : f.startsWith('src/node/') ? 'node' : f.startsWith('bin/') ? 'bin' : 'other');
const name = (f) => path.posix.basename(f, '.js');

test('每个 import 都指向存在的文件', () => {
  for (const [f, { local }] of graph) for (const t of local) assert.ok(fs.existsSync(path.join(root, t)), `${f} 引用了不存在的 ${t}`);
});

test('分层：只允许向下依赖（domain ← web / node ← bin）', () => {
  const allowed = { domain: ['domain'], web: ['domain', 'web'], node: ['domain', 'node'], bin: ['domain', 'node'] };
  for (const [f, { local }] of graph) {
    for (const t of local) {
      assert.ok(allowed[layerOf(f)].includes(layerOf(t)), `${f}（${layerOf(f)} 层）不能依赖 ${t}（${layerOf(t)} 层）`);
    }
  }
});

test('Node 内置模块只能出现在 node 层和 bin', () => {
  for (const [f, { builtin }] of graph) {
    if (['node', 'bin'].includes(layerOf(f))) continue;
    assert.deepEqual(builtin, [], `${f} 不能引用 ${builtin.join('、')}（浏览器里跑不了）`);
  }
});

test('domain 是纯逻辑：不碰 DOM、存储、进程、网络', () => {
  const banned = /(?<![\w.$])(document|window|localStorage|sessionStorage|navigator|location|process|Buffer|require|fetch|XMLHttpRequest|WebSocket|EventSource)(?![\w$])/;
  for (const f of files.filter((x) => layerOf(x) === 'domain')) {
    const code = stripComments(read(f)).replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, "''");
    const hit = code.match(banned);
    assert.equal(hit, null, `${f} 用了 ${hit?.[1]}：domain 层不能依赖运行环境`);
  }
});

test('domain 内部依赖方向固定（time → dates → task → state，其余只向下）', () => {
  const allowed = {
    time: [],
    dates: ['time'],
    task: ['time', 'dates'],
    state: ['task'],
    format: ['time', 'dates', 'task'],
    nlp: ['time', 'dates', 'task'],
    report: ['time', 'dates', 'task'],
    ops: ['time', 'dates', 'task', 'nlp', 'format', 'report'],
  };
  const domain = files.filter((f) => layerOf(f) === 'domain');
  assert.deepEqual(domain.map(name).sort(), Object.keys(allowed).sort(), '新增 / 删除 domain 模块时，请同步这张依赖表');
  for (const f of domain) {
    for (const d of graph.get(f).local.map(name)) assert.ok(allowed[name(f)].includes(d), `domain/${name(f)} 不应该依赖 domain/${d}`);
  }
});

test('web：界面模块（ui/*）互不引用，也不引用入口；只有 app.js 装配它们', () => {
  for (const f of files.filter((x) => x.startsWith('src/web/'))) {
    for (const t of graph.get(f).local) {
      if (f.startsWith('src/web/ui/')) {
        assert.ok(!t.startsWith('src/web/ui/'), `${f} 不能引用另一个界面模块 ${t}（通过 app 对象协作）`);
        assert.notEqual(t, 'src/web/app.js', `${f} 不能引用入口 app.js`);
      } else if (f !== 'src/web/app.js') {
        assert.ok(!t.startsWith('src/web/ui/') && t !== 'src/web/app.js', `${f} 不能引用界面模块或入口 ${t}`);
      }
    }
  }
});

test('web：只有 app.js 直接改当前日期（其它模块用 goTo / showDay）', () => {
  for (const f of files.filter((x) => x.startsWith('src/web/') && x !== 'src/web/app.js')) {
    assert.doesNotMatch(stripComments(read(f)), /\bapp\.selected\s*=[^=]/, `${f} 不能直接给 app.selected 赋值`);
  }
});

test('没有循环依赖', () => {
  const state = new Map();
  const stack = [];
  function visit(f) {
    if (state.get(f) === 2) return;
    assert.notEqual(state.get(f), 1, `循环依赖：${[...stack.slice(stack.indexOf(f)), f].join(' → ')}`);
    state.set(f, 1);
    stack.push(f);
    for (const t of graph.get(f)?.local ?? []) visit(t);
    stack.pop();
    state.set(f, 2);
  }
  for (const f of files) visit(f);
});

test('src 里的代码不引用测试文件、不引用已拆掉的 core.js、不绕道汇总文件', () => {
  for (const [f, { raw }] of graph) {
    for (const spec of raw) {
      assert.doesNotMatch(spec, /(^|\/)core\.js$/, `${f}：core.js 已拆成 time / dates / task / state`);
      assert.doesNotMatch(spec, /test\//, `${f} 不能引用测试文件`);
      assert.doesNotMatch(spec, /(^|\/)index\.js$/, `${f} 不能引用汇总文件，直接引用具体模块`);
    }
  }
});

test('内聚：单个源文件不超过 400 行（超了就该拆）', () => {
  for (const f of files) assert.ok(read(f).split('\n').length <= 400, `${f} 超过 400 行，按职责拆开`);
});

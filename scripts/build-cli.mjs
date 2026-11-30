#!/usr/bin/env node
// 把 CLI 打成单文件可执行（Node SEA）：esbuild 打成一个 CJS 文件 → 生成 SEA blob → 注入到当前平台的 node 可执行文件里。
// 产物：dist/cli/todo-gantt-<macos|linux|windows>-<arm64|x64>[.exe]（含 todo-gantt mcp，可直接给 agent 当 MCP 命令）。
// 只在打包时用到 esbuild / postject（装到 dist/.tools，版本固定，不进 package.json），项目本身仍然零依赖。
// 用法：node scripts/build-cli.mjs            （要求 Node ≥ 22，且在目标平台上跑——SEA 会复制当前的 node 可执行文件）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ESBUILD = '0.25.0';
const POSTJECT = '1.0.0-alpha.6';
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist', 'cli');
const tools = path.join('dist', '.tools'); // 相对路径，不含空格：Windows 下 npm 要经 shell 调用，路径里有空格会被拆开
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const plat = { darwin: 'macos', win32: 'windows', linux: 'linux' }[process.platform];
if (!plat) throw new Error(`不支持的平台：${process.platform}`);
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('需要 Node 22 或更高');
const exe = path.join(out, `todo-gantt-${plat}-${process.arch}${plat === 'windows' ? '.exe' : ''}`);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 打包工具装在 dist/.tools（不进 package.json）。之后都用它们的 JS 接口，不拼命令行——Windows 的 cmd.exe 会吃掉参数里的引号。
console.log('· 安装打包工具（esbuild、postject）');
execFileSync('npm', ['install', '--no-save', '--no-audit', '--no-fund', '--loglevel=error', '--prefix', tools, `esbuild@${ESBUILD}`, `postject@${POSTJECT}`],
  { stdio: 'inherit', cwd: root, shell: process.platform === 'win32' });
const need = createRequire(path.join(root, tools, 'noop.js'));
const esbuild = need('esbuild');
const { inject } = need('postject');

console.log(`· 打包 JS（${version}）`);
await esbuild.build({
  entryPoints: [path.join(root, 'bin', 'todo-gantt.js')],
  outfile: path.join(out, 'bundle.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22', logLevel: 'warning',
  define: {
    __TODO_GANTT_VERSION__: JSON.stringify(version),
    // import.meta.url 只有 server.js 用来找网页文件，单文件版用不到；给个可用的占位，避免加载时抛错
    'import.meta.url': '__import_meta_url',
  },
  banner: { js: 'const __import_meta_url = require("node:url").pathToFileURL(__filename).href;' },
});

console.log('· 生成 SEA blob');
fs.writeFileSync(path.join(out, 'sea-config.json'), JSON.stringify({
  main: path.join(out, 'bundle.cjs'), output: path.join(out, 'sea-prep.blob'), disableExperimentalSEAWarning: true,
}));
execFileSync(process.execPath, ['--experimental-sea-config', path.join(out, 'sea-config.json')], { stdio: 'inherit', cwd: root });

console.log(`· 注入到 node 可执行文件 → ${path.basename(exe)}`);
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
if (plat === 'macos') execFileSync('codesign', ['--remove-signature', exe], { stdio: 'inherit' });
await inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(out, 'sea-prep.blob')), {
  sentinelFuse: FUSE,
  ...(plat === 'macos' ? { machoSegmentName: 'NODE_SEA' } : {}),
});
if (plat === 'macos') execFileSync('codesign', ['--sign', '-', exe], { stdio: 'inherit' });

for (const f of ['bundle.cjs', 'sea-config.json', 'sea-prep.blob']) fs.rmSync(path.join(out, f), { force: true });
console.log(`已生成 ${path.relative(root, exe)}（${(fs.statSync(exe).size / 1048576).toFixed(0)} MB）`);

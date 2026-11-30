// 时段待办服务（零依赖 Node）：给浏览器 / PWA / 各端 App 提供页面与数据接口，给远程 agent 提供 MCP。
//   GET  /healthz                     健康检查（不需要口令）
//   GET  /login  POST /login           口令登录（写 HttpOnly cookie）
//   GET  /  /src/*                     页面（服务模式：数据走下面的接口）
//   GET  /api/state  PUT /api/state    整份读写；PUT 带 baseRev，被别人改过返回 409 + 最新内容
//   GET  /api/events                   SSE：数据文件一变就推 { rev }
//   GET  /api/tasks  POST /api/tasks   查 / 建任务（脚本用，建的任务 source = api）
//   GET  /api/report                   报表（?period=week|month|last7|last30&date=&from=&to=&format=md|json）
//   POST /mcp                          MCP（Streamable HTTP，JSON 回复）
// 鉴权：Authorization: Bearer <口令>，或登录后的 cookie。口令取 TODO_GANTT_TOKEN；没设就生成一个存进数据目录并打印。
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareAndWrite, dataDir, dataFile, hashText, mutate, readState, readText } from '../src/datafile.js';
import { createMcpHandler } from '../src/mcp.js';
import { addTask, listTasks, taskJSON } from '../src/ops.js';
import { REPORT_PERIODS, buildReport, reportMarkdown, reportRange } from '../src/report.js';
import { parseDateText } from '../src/nlp.js';
import { toDateKey } from '../src/core.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const MAX_BODY = 2 * 1024 * 1024;
const NODE_ONLY = new Set(['src/datafile.js', 'src/mcp.js']);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png',
};

function loadToken(env) {
  if (env.TODO_GANTT_TOKEN) return { token: env.TODO_GANTT_TOKEN, generated: false };
  const f = path.join(dataDir(env), 'server-token');
  try {
    const t = fs.readFileSync(f, 'utf8').trim();
    if (t) return { token: t, generated: false, file: f };
  } catch { /* 第一次启动 */ }
  const t = randomBytes(18).toString('base64url');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${t}\n`, { mode: 0o600 });
  return { token: t, generated: true, file: f };
}

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求太大'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const LOGIN_PAGE = (failed) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>登录 · 时段待办</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f6f7;font:14px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:#1c1c1e}
form{background:#fff;border:1px solid #e7e7ea;border-radius:14px;padding:28px;width:min(320px,90vw);display:flex;flex-direction:column;gap:12px}
h1{margin:0;font-size:18px}p{margin:0;color:#8e8e93;font-size:12.5px}input{padding:9px 11px;border:1px solid #e7e7ea;border-radius:8px;font:inherit}
button{padding:9px;border:0;border-radius:8px;background:#5b5bd6;color:#fff;font:inherit;cursor:pointer}.bad{color:#e5484d}
@media(prefers-color-scheme:dark){body{background:#111113;color:#ececef}form{background:#19191c;border-color:#2a2a2e}input{background:#232327;border-color:#2a2a2e;color:#ececef}}
</style></head><body><form method="post" action="login"><h1>时段待办</h1><p>输入服务的访问口令（TODO_GANTT_TOKEN）。</p>
<input type="password" name="token" autofocus autocomplete="current-password" placeholder="访问口令">${failed ? '<p class="bad">口令不对</p>' : ''}<button>进入</button></form></body></html>`;

export function startServer({ env = process.env, port = Number(env.PORT || 8080), host = env.HOST || '0.0.0.0', version = '0.0.0', log = console.log } = {}) {
  const file = dataFile(env);
  const { token, generated, file: tokenFile } = loadToken(env);
  const handleMcp = createMcpHandler({ version, file });
  const clients = new Set();
  let lastRev = hashText(readText(file) ?? '');

  // 数据文件一变（页面、agent、容器里的 CLI 都算）就推给所有页面
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let timer = null;
  const watcher = fs.watch(path.dirname(file), () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const rev = hashText(readText(file) ?? '');
      if (rev === lastRev) return;
      lastRev = rev;
      for (const res of clients) res.write(`event: state\ndata: ${JSON.stringify({ rev })}\n\n`);
    }, 100);
  });

  const authed = (req) => {
    const h = req.headers.authorization ?? '';
    if (h.startsWith('Bearer ') && safeEqual(h.slice(7).trim(), token)) return true;
    const m = (req.headers.cookie ?? '').match(/(?:^|;\s*)tg_token=([^;]+)/);
    return Boolean(m && safeEqual(decodeURIComponent(m[1]), token));
  };

  const send = (res, status, body, type = 'application/json; charset=utf-8', extra = {}) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };

  function servePage(res) {
    const text = readText(file);
    const boot = JSON.stringify({ text, rev: hashText(text ?? '') }).replace(/</g, '\\u003c');
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .replace('<script type="module" src="src/app.js"></script>', `<script>window.__TODO_GANTT_SERVER__ = ${boot};</script>\n  <script type="module" src="src/app.js"></script>`);
    send(res, 200, html, TYPES['.html'], { 'referrer-policy': 'no-referrer' });
  }

  function serveStatic(res, rel) {
    const p = path.normalize(path.join(root, rel));
    const ok = (rel.startsWith('src/') || rel === 'manifest.webmanifest' || rel === 'sw.js' || rel.startsWith('icons/'))
      && !NODE_ONLY.has(rel) && p.startsWith(root) && fs.existsSync(p) && fs.statSync(p).isFile();
    if (!ok) return send(res, 404, { error: 'not found' });
    send(res, 200, fs.readFileSync(p), TYPES[path.extname(p)] ?? 'application/octet-stream');
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const route = url.pathname.replace(/^\/+/, '');
      if (route === 'healthz') return send(res, 200, { ok: true, version });

      if (route === 'login') {
        if (req.method === 'POST') {
          const form = new URLSearchParams(await readBody(req));
          if (safeEqual(form.get('token') ?? '', token)) {
            return send(res, 303, '', 'text/plain', {
              location: './',
              // 放在 HTTPS 反向代理后面时（X-Forwarded-Proto: https）cookie 只在 HTTPS 下发送
              'set-cookie': `tg_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`,
            });
          }
          await new Promise((r) => setTimeout(r, 600)); // 拖慢暴力尝试
          return send(res, 401, LOGIN_PAGE(true), TYPES['.html']);
        }
        return send(res, 200, LOGIN_PAGE(false), TYPES['.html']);
      }

      // 安装为应用需要的清单、图标、service worker 不含数据，公开（浏览器取清单时不带 cookie）
      if (req.method === 'GET' && (route === 'manifest.webmanifest' || route === 'sw.js' || route.startsWith('icons/'))) return serveStatic(res, route);

      if (!authed(req)) {
        if (req.method === 'GET' && (route === '' || route === 'index.html')) return send(res, 303, '', 'text/plain', { location: 'login' });
        return send(res, 401, { error: '需要访问口令' }, undefined, { 'www-authenticate': 'Bearer' });
      }

      if (route === '' || route === 'index.html') return servePage(res);

      if (route === 'api/state') {
        if (req.method === 'GET') {
          const text = readText(file);
          return send(res, 200, { text, rev: hashText(text ?? '') });
        }
        if (req.method === 'PUT') {
          const { text, baseRev } = JSON.parse(await readBody(req));
          const r = compareAndWrite(file, String(text ?? ''), String(baseRev ?? ''));
          if (r.error) return send(res, 400, { error: r.error });
          if (r.conflict) return send(res, 409, { text: r.text, rev: r.rev });
          return send(res, 200, { rev: r.rev });
        }
      }

      if (route === 'api/events' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write(`event: state\ndata: ${JSON.stringify({ rev: lastRev })}\n\n`);
        clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
        req.on('close', () => {
          clearInterval(ping);
          clients.delete(res);
        });
        return undefined;
      }

      if (route === 'api/tasks') {
        const now = new Date();
        if (req.method === 'GET') {
          const q = Object.fromEntries(url.searchParams);
          const r = listTasks(readState(file).tasks, { date: q.date, from: q.from, to: q.to, week: q.week === 'true', includeDone: q.undone !== 'true' }, now);
          if (r.error) return send(res, 400, r);
          return send(res, 200, { from: r.from, to: r.to, tasks: r.tasks.map((t) => taskJSON(t, now)) });
        }
        if (req.method === 'POST') {
          const input = JSON.parse(await readBody(req));
          const r = mutate(file, (tasks) => addTask(tasks, { ...input, source: 'api' }, now));
          if (r.error) return send(res, 400, r);
          return send(res, 201, taskJSON(r.task, now));
        }
      }

      if (route === 'api/report' && req.method === 'GET') {
        const q = Object.fromEntries(url.searchParams);
        const now = new Date();
        const base = q.date ? parseDateText(q.date, now) : toDateKey(now);
        if (!base) return send(res, 400, { error: '日期看不懂' });
        let range = reportRange(q.period in REPORT_PERIODS ? q.period : 'week', base);
        if (q.from || q.to) range = { from: parseDateText(q.from ?? q.to, now), to: parseDateText(q.to ?? q.from, now) };
        const r = buildReport(readState(file).tasks, { from: range.from, to: range.to, now });
        return q.format === 'md' ? send(res, 200, reportMarkdown(r), 'text/markdown; charset=utf-8') : send(res, 200, r);
      }

      if (route === 'mcp') {
        if (req.method !== 'POST') return send(res, 405, { error: '只支持 POST' }, undefined, { allow: 'POST' });
        const body = JSON.parse(await readBody(req));
        const replies = (Array.isArray(body) ? body : [body]).map(handleMcp).filter(Boolean);
        if (!replies.length) return send(res, 202, '');
        return send(res, 200, Array.isArray(body) ? replies : replies[0]);
      }

      if (req.method === 'GET') return serveStatic(res, route);
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      const status = e.status ?? (e instanceof SyntaxError ? 400 : 500);
      if (!res.headersSent) send(res, status, { error: e.message });
      else res.end();
    }
  });

  server.listen(port, host, () => {
    log(`时段待办服务 ${version}：http://${host === '0.0.0.0' ? 'localhost' : host}:${server.address().port}/  数据：${file}`);
    if (generated) log(`没设 TODO_GANTT_TOKEN，已生成访问口令：${token}（存在 ${tokenFile}）`);
    else if (tokenFile) log(`访问口令存在 ${tokenFile}`);
  });
  server.on('close', () => watcher.close());
  server.on('error', (e) => {
    log(e.code === 'EADDRINUSE' ? `端口 ${port} 已被占用：换一个端口（--port 或环境变量 PORT）再启动。` : `服务启动失败：${e.message}`);
    watcher.close();
    if (!env.TODO_GANTT_NO_EXIT) process.exit(1);
  });
  return server;
}

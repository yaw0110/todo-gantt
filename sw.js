// PWA 用的 service worker：页面外壳（脚本、样式、图标）缓存起来，断网也能打开；数据接口永远走网络。
const CACHE = 'todo-gantt-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/(api|mcp|login|healthz)(\/|$)/.test(url.pathname)) return; // 数据与登录不缓存
  // 网络优先：拿到就更新缓存；断网时用缓存
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match(e.request)));
});

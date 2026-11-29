// 服务模式的存储：页面由「时段待办服务」打开时（window.__TODO_GANTT_SERVER__），数据走服务接口。
// - 保存：PUT api/state 带上次同步的版本号；被别人（agent、另一台设备）改过 → 409 + 最新内容 → 交给页面三方合并后再存
// - 外部改动：SSE api/events 推送版本号 → 拉最新内容 → 三方合并
// - 断网：改动留在页面里，3 秒后重试；恢复后补拉一次
export function createRemote(boot) {
  let synced = boot.text ?? null; // 服务上最后一次确认的内容
  let rev = boot.rev;
  let pending = null; // 等着发出去的最新内容
  let inflight = false;
  let recheck = false;
  let retry = null;
  let handlers = { onExternal() {}, onStatus() {} };

  const toLogin = () => { location.href = 'login'; };

  async function flush() {
    if (inflight || pending == null || retry) return;
    inflight = true;
    const text = pending;
    pending = null;
    try {
      const res = await fetch('api/state', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, baseRev: rev }),
      });
      if (res.status === 401) return toLogin();
      const j = await res.json();
      if (res.status === 409) {
        const base = synced;
        synced = j.text;
        rev = j.rev;
        handlers.onStatus('ok');
        handlers.onExternal(j.text, base, true); // 合并后页面会再存一次
      } else if (res.ok) {
        synced = text;
        rev = j.rev;
        handlers.onStatus('ok');
      } else {
        handlers.onStatus('error', j.error);
      }
    } catch {
      if (pending == null) pending = text;
      handlers.onStatus('offline');
      retry = setTimeout(() => { retry = null; flush(); }, 3000);
    } finally {
      inflight = false;
      if (recheck) {
        recheck = false;
        refresh();
      }
      if (pending != null && !retry) flush();
    }
  }

  async function refresh() {
    if (inflight) {
      recheck = true;
      return;
    }
    try {
      const res = await fetch('api/state');
      if (res.status === 401) return toLogin();
      const j = await res.json();
      handlers.onStatus('ok');
      if (j.rev === rev) return;
      const base = synced;
      synced = j.text;
      rev = j.rev;
      handlers.onExternal(j.text ?? '{"tasks":[]}', base, false);
    } catch {
      handlers.onStatus('offline');
    }
  }

  return {
    storage: {
      getItem: () => synced,
      setItem: (_key, value) => {
        pending = value;
        flush();
      },
    },
    connect(h) {
      handlers = h;
      const es = new EventSource('api/events');
      es.addEventListener('state', (e) => {
        if (JSON.parse(e.data).rev !== rev) refresh();
      });
      es.addEventListener('open', () => handlers.onStatus('ok'));
      es.addEventListener('error', () => handlers.onStatus('offline'));
    },
  };
}

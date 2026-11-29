// 宿主差异：服务模式（由「时段待办服务」打开）、Mac App 本地模式（WKWebView + 原生桥）、普通浏览器。
// 页面里只有这里知道数据存在哪。
import { h } from './dom.js';
import { createRemote } from './remote.js';

/** 服务注入的启动数据 { text, rev }；不是服务模式时为 null */
export const server = window.__TODO_GANTT_SERVER__ ?? null;
const remote = server ? createRemote(server) : null;

const bridge = window.__TODO_GANTT_NATIVE__;
/** Mac App 本地模式注入的启动数据；服务模式和浏览器里为 null */
export const native = !server && bridge && window.webkit?.messageHandlers?.store ? bridge : null;

/** 发消息给原生层（浏览器里什么也不做） */
export const post = (name, body) => window.webkit?.messageHandlers?.[name]?.postMessage(body);

/** 存储：服务模式走接口；App 本地模式经原生桥写 data.json；浏览器里用 localStorage（可能不可用） */
export function pickStorage() {
  if (remote) return remote.storage;
  if (native) {
    return {
      getItem: () => native.initial ?? null,
      setItem: (_key, value) => {
        native.initial = value;
        post('store', value);
      },
    };
  }
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** 导出文件：App 里弹系统保存面板；浏览器里触发下载 */
export function saveFile(name, content) {
  if (window.webkit?.messageHandlers?.exportFile) {
    post('exportFile', { name, content });
    return;
  }
  const a = h('a', { href: URL.createObjectURL(new Blob([content], { type: 'application/json' })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 服务模式：开始接收外部改动推送；handlers = { onExternal(text, base, mustSave), onStatus(status, detail) } */
export function connectRemote(handlers) {
  remote?.connect(handlers);
}

/** 页面首屏渲染完：通知原生层（自检截图从这里开始计时） */
export const notifyReady = () => post('ready', 'ok');

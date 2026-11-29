// 宿主差异：Mac App（WKWebView + 原生桥）还是普通浏览器。页面里只有这里知道原生桥的存在。
import { h } from './dom.js';

const bridge = window.__TODO_GANTT_NATIVE__;
/** Mac App 注入的启动数据；在浏览器里为 null */
export const native = bridge && window.webkit?.messageHandlers?.store ? bridge : null;

/** 发消息给原生层（浏览器里什么也不做） */
export const post = (name, body) => window.webkit?.messageHandlers?.[name]?.postMessage(body);

/** 存储：App 里经原生桥写 data.json；浏览器里用 localStorage（可能不可用） */
export function pickStorage() {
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
  if (native) {
    post('exportFile', { name, content });
    return;
  }
  const a = h('a', { href: URL.createObjectURL(new Blob([content], { type: 'application/json' })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 页面首屏渲染完：通知原生层（自检截图从这里开始计时） */
export const notifyReady = () => post('ready', 'ok');

// 底部提示条：一句话 + 可选的一个动作按钮（如「撤销」），5 秒后自动收起
import { $, h } from '../dom.js';

let timer;

export function toast(message, actionLabel, onAction) {
  const el = $('toast');
  el.replaceChildren(
    h('span', {}, message),
    actionLabel ? h('button', { type: 'button', onclick: () => { onAction(); el.hidden = true; } }, actionLabel) : null,
  );
  el.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { el.hidden = true; }, 5000);
}

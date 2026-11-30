/** 极简 DOM 构造：h('div', { class, style, dataset, onclick }, ...children)。文本一律走 textContent，不拼 HTML。 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
        else el.style[sk] = sv;
      }
    } else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

export const $ = (id) => document.getElementById(id);

/** 给几个 data-id 相同的元素（甘特条、甘特行、清单项）一起加 / 去 class */
export function markTask(id, cls, on = true) {
  const sel = CSS.escape(id);
  document.querySelectorAll(`.g-bar[data-id="${sel}"], .g-row[data-id="${sel}"], .item[data-id="${sel}"]`)
    .forEach((el) => el.classList.toggle(cls, on));
}

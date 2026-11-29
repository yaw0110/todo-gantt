// 报表视图：右侧区域换成分析报表（周期切换、指标、结论、分类、来源、每日趋势、时段分布、过时清单）
import { $, h } from '../dom.js';
import { colorIndex, dateLabel, formatDuration, parseDateKey, weekdayLabel } from '../core.js';
import { REPORT_PERIODS, buildReport, reportMarkdown, reportRange } from '../report.js';

export function currentRange(app) {
  return reportRange(app.reportPeriod, app.selected);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, text);
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

const card = (title, ...body) => h('section', { class: 'rp-card' }, title ? h('h3', {}, title) : null, ...body);

function kpi(label, value, sub, tone) {
  return h('div', { class: `rp-kpi${tone ? ` ${tone}` : ''}` }, h('small', {}, label), h('b', {}, value), sub ? h('span', {}, sub) : null);
}

export function renderReport(app, now) {
  const range = currentRange(app);
  const r = buildReport(app.store.state.tasks, { from: range.from, to: range.to, now });
  const { totals, previous } = r;
  const delta = previous.tasks ? totals.completionRate - previous.completionRate : null;
  const maxDay = Math.max(60, ...r.byDay.map((d) => d.plannedMin));
  const maxHour = Math.max(1, ...r.byHour);
  const src = r.bySource;
  const srcMax = Math.max(1, src.app.plannedMin, src.agent.plannedMin);

  const head = h('div', { class: 'rp-head' },
    h('div', { class: 'seg rp-period', role: 'group', 'aria-label': '报表周期' },
      Object.entries(REPORT_PERIODS).map(([k, label]) => h('button', {
        type: 'button', 'aria-pressed': String(app.reportPeriod === k),
        onclick: () => { app.reportPeriod = k; app.render(); },
      }, label))),
    h('span', { class: 'spacer' }),
    h('button', {
      type: 'button', class: 'ghost rp-copy', title: '复制 Markdown 版报表（可贴给 agent 或写周报）',
      onclick: async () => app.toast((await copyText(reportMarkdown(r))) ? '已复制 Markdown 报表' : '复制失败'),
    }, '复制 Markdown'));

  const kpis = h('div', { class: 'rp-kpis' },
    kpi('完成率', `${totals.completionRate}%`, delta == null ? `${totals.done} / ${totals.tasks} 项` : `${delta >= 0 ? '↑' : '↓'} ${Math.abs(delta)} 个点 · 上期 ${previous.completionRate}%`, delta == null ? '' : delta >= 0 ? 'up' : 'down'),
    kpi('计划时长', formatDuration(totals.plannedMin), `${totals.activeDays} / ${r.range.days} 天有安排`),
    kpi('已完成时长', formatDuration(totals.doneMin), `按时长 ${totals.timeCompletionRate}%`),
    kpi('过时未完成', String(totals.overdue), totals.overdue ? '需要处理' : '没有积压', totals.overdue ? 'warn' : ''));

  const insights = card('结论', h('ul', { class: 'rp-insights' }, r.insights.map((s) => h('li', {}, s))));

  const cats = card('按分类',
    r.byCategory.length ? h('div', { class: 'rp-bars' }, r.byCategory.map((c) => h('div', { class: `rp-bar-row c${colorIndex(c.category === '未分类' ? '' : c.category)}` },
      h('span', { class: 'rp-name' }, h('i'), c.category),
      h('span', { class: 'rp-track' }, h('i', { style: { width: `${c.share}%` } })),
      h('span', { class: 'rp-val' }, `${formatDuration(c.plannedMin)} · ${c.completionRate}%`))))
      : h('p', { class: 'rp-empty' }, '没有数据'));

  const sources = card('来源：App 与 agent',
    h('div', { class: 'rp-bars' },
      [['App 手动', src.app, 'c0', ''], ['agent', src.agent, 'c5', `CLI ${src.agent.via.cli} · MCP ${src.agent.via.mcp} · 服务 ${src.agent.via.api}`]].map(([name, s, c, via]) => h('div', { class: `rp-bar-row ${c}`, title: via || null },
        h('span', { class: 'rp-name' }, h('i'), name),
        h('span', { class: 'rp-track' }, h('i', { style: { width: `${(s.plannedMin / srcMax) * 100}%` } })),
        h('span', { class: 'rp-val' }, `${s.tasks} 项 · 完成 ${s.completionRate}%`)))),
    src.agent.tasks ? h('p', { class: 'rp-note' }, `agent 写入途径：CLI ${src.agent.via.cli} 项 · MCP ${src.agent.via.mcp} 项 · 服务接口 ${src.agent.via.api} 项`) : null);

  const trend = card('每日趋势',
    h('div', { class: `rp-days${r.byDay.length > 14 ? ' dense' : ''}` }, r.byDay.map((d) => {
      const dd = parseDateKey(d.date);
      return h('button', {
        type: 'button', class: 'rp-day', title: `${dateLabel(d.date)}：计划 ${formatDuration(d.plannedMin)}，完成 ${formatDuration(d.doneMin)}（${d.done}/${d.tasks} 项）`,
        onclick: () => { app.selected = d.date; app.store.setSettings({ view: 'day' }); },
      },
      h('span', { class: 'rp-col' },
        h('i', { class: 'plan', style: { height: `${(d.plannedMin / maxDay) * 100}%` } }),
        h('i', { class: 'done', style: { height: `${(d.doneMin / maxDay) * 100}%` } })),
      h('small', {}, r.byDay.length > 14 ? String(dd.getDate()) : `${weekdayLabel(d.date).slice(1)} ${dd.getMonth() + 1}/${dd.getDate()}`));
    })),
    h('div', { class: 'rp-legend' }, h('span', {}, h('i', { class: 'plan' }), '计划'), h('span', {}, h('i', { class: 'done' }), '完成')));

  const hours = card('时段分布',
    h('div', { class: 'rp-hours' }, r.byHour.map((min, hr) => h('span', {
      class: 'rp-hour', title: `${hr}–${hr + 1} 点：共安排 ${formatDuration(min)}`,
      style: { '--a': min ? 0.15 + 0.85 * (min / maxHour) : 0 },
    }, hr % 3 === 0 ? h('small', {}, String(hr)) : null))));

  const overdue = r.overdue.length ? card(`过时未完成（${totals.overdue}）`,
    h('ul', { class: 'rp-overdue' }, r.overdue.map((t) => h('li', {
      onclick: () => { app.selected = t.date; app.store.setSettings({ view: 'day' }); }, title: '去那一天',
    }, h('span', {}, `${dateLabel(t.date)} ${t.start}–${t.end}`), h('b', {}, t.title))))) : null;

  $('chart').replaceChildren(h('div', { class: 'report' },
    head, kpis, insights,
    h('div', { class: 'rp-grid' }, cats, sources),
    trend, hours, overdue));
}

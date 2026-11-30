// 一句话任务解析（中文为主）。纯函数，不碰 DOM。
//   '明天上午10点和产品开会一个半小时'  '周三下午3-5点 评审 #工作'  '半小时后 给妈妈打电话'
//   '9:00-10:30 写周报'  '晚上八点到十点 看书'  '写代码到11点'  '读书 1.5h'
import { DAY_MIN, DEFAULT_DURATION, clamp, minutesOf, snapUp } from './time.js';
import { addDays, isValidDateKey, toDateKey, weekStart } from './dates.js';
import { DEFAULT_START } from './task.js';

// ---------- 中文数字 ----------

const CN_DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN = '[零〇一二两三四五六七八九十]';

export function cnToNumber(s) {
  if (/^\d+$/.test(s)) return Number(s);
  if (s.includes('十')) {
    const [a, b, extra] = s.split('十');
    if (extra !== undefined) return null;
    const tens = a === '' ? 1 : CN_DIGIT[a];
    const ones = b === '' ? 0 : CN_DIGIT[b];
    return tens == null || ones == null ? null : tens * 10 + ones;
  }
  let n = 0;
  for (const ch of s) {
    if (CN_DIGIT[ch] == null) return null;
    n = n * 10 + CN_DIGIT[ch];
  }
  return n;
}

const cnNum = (m) => {
  const n = cnToNumber(m);
  return n == null ? m : String(n);
};

function normalize(text) {
  return String(text ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':')
    .replace(/[～〜]/g, '~')
    .replace(/[—–－]/g, '-')
    .replace(/＃/g, '#')
    // 「三点」「十一月三十号」「两个小时」「一个半小时」「一刻钟」里的中文数字
    .replace(new RegExp(`(?<!周|星期|礼拜)${CN}{1,3}(?=\\s*(?:个\\s*半?)?\\s*(?:点|时|小时|钟头|钟|分钟|分|刻|号|日|月|半))`, 'g'), cnNum)
    // 「十点十五」「三点零五」里点后面的分钟
    .replace(new RegExp(`([点时])(${CN}{1,3})`, 'g'), (_, a, n) => a + cnNum(n));
}

const blank = (s, from, to) => s.slice(0, from) + ' '.repeat(to - from) + s.slice(to);
function cut(s, m) {
  return blank(s, m.index, m.index + m[0].length);
}

// ---------- 日期 ----------

const WEEKDAY_CH = '一二三四五六日天';

function extractDate(s, today) {
  const year = Number(today.slice(0, 4));
  const key = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let m;

  if ((m = s.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/))) {
    const k = key(m[1], m[2], m[3]);
    if (isValidDateKey(k)) return { date: k, s: cut(s, m) };
  }
  if ((m = s.match(/(?<!\d)(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/))) {
    const k = key(year, m[1], m[2]);
    if (isValidDateKey(k)) return { date: k, s: cut(s, m) };
  }
  if ((m = s.match(/(?<![\d/:.])(\d{1,2})\/(\d{1,2})(?![\d/])/))) {
    const k = key(year, m[1], m[2]);
    if (isValidDateKey(k)) return { date: k, s: cut(s, m) };
  }
  if ((m = s.match(/(下下|下|这|本|上)?\s*个?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/))) {
    const ch = m[2];
    const idx = /\d/.test(ch) ? Number(ch) - 1 : Math.min(6, WEEKDAY_CH.indexOf(ch));
    const base = weekStart(today);
    const shift = { 下下: 14, 下: 7, 上: -7, 这: 0, 本: 0 }[m[1]];
    let d = addDays(base, (shift ?? 0) + idx);
    if (shift === undefined && d < today) d = addDays(d, 7);
    return { date: d, s: cut(s, m) };
  }
  if ((m = s.match(/大后天|后天|明天|明日|明早|明晚|今天|今日|今早|今晚|昨天/))) {
    const off = { 大后天: 3, 后天: 2, 明天: 1, 明日: 1, 明早: 1, 明晚: 1, 今天: 0, 今日: 0, 今早: 0, 今晚: 0, 昨天: -1 }[m[0]];
    // 今晚 / 明早 这类同时带出时段
    const period = /晚$/.test(m[0]) ? '晚上' : /早$/.test(m[0]) ? '早上' : '';
    const rest = s.slice(0, m.index) + period.padEnd(m[0].length, ' ') + s.slice(m.index + m[0].length);
    return { date: addDays(today, off), s: rest };
  }
  if ((m = s.match(/(?<![\d月.:/])(\d{1,2})\s*[日号](?![\d])/))) {
    const k = key(year, today.slice(5, 7), m[1]);
    if (isValidDateKey(k)) return { date: k, s: cut(s, m) };
  }
  return { date: null, s };
}

// ---------- 时间 ----------

const PERIOD = '凌晨|半夜|清晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|夜间';
const PERIOD_DEFAULT = {
  凌晨: 300, 清晨: 420, 早上: 480, 早晨: 480, 上午: 540, 中午: 720, 午后: 780,
  下午: 840, 傍晚: 1080, 晚上: 1140, 夜里: 1260, 夜间: 1260, 半夜: 1380,
};
const EVENING = new Set(['午后', '下午', '傍晚', '晚上', '夜里', '夜间']);
const SEP = '(?:-|~|到|至)';
const NOT_TIME_AFTER = '点|时|月|号|日|个|小时|分|刻|天|周|年|h|m|人|%|岁|页|题|章|节|次|遍|公里|km|k|元|块|号';

const TIME_RE = new RegExp(
  `(?:(${PERIOD})\\s*)?(?<![\\d.:/])(\\d{1,2})(?:`
    + ':(\\d{2})'
    + '|\\.(\\d{2})(?!\\d|\\s*(?:h|小时|个|分|m))'
    + '|\\s*[点时]钟?(?:(半)|(1刻)|(3刻)|(\\d{1,2})(?:\\s*分(?!钟))?)?'
    + ')(?!\\d)',
  'g',
);

/** 9-10、下午3-5 这类没写「点」的区间补成「9点-10点」，交给 TIME_RE */
function markBareRanges(s) {
  return s
    .replace(new RegExp(`(?<![\\d.:/-])(\\d{1,2})(\\s*${SEP}\\s*)(?=\\d{1,2}\\s*[点时:])`, 'g'), '$1点$2')
    .replace(new RegExp(`(?<![\\d.:/-])(\\d{1,2})(\\s*${SEP}\\s*)(\\d{1,2})(?![\\d.:/]|\\s*(?:${NOT_TIME_AFTER}))`, 'g'),
      (all, a, sep, b) => (Number(a) <= 24 && Number(b) <= 24 ? `${a}点${sep}${b}点` : all));
}

function tokenMinutes(tok, period) {
  let h = tok.h;
  if (h > 24 || tok.m > 59) return null;
  if (period === '凌晨' || period === '半夜') {
    if (h === 12) h = 0;
  } else if (period === '中午') {
    if (h >= 1 && h <= 3) h += 12;
  } else if (EVENING.has(period)) {
    if (h < 12) h += 12;
    else if (h === 12) h = 24;
  } else if (!period && h >= 1 && h <= 5) {
    h += 12; // 没说上午下午的「3点开会」按下午理解
  }
  const v = h * 60 + tok.m;
  return v <= DAY_MIN ? v : null;
}

function findTimes(s) {
  const toks = [];
  for (const m of s.matchAll(TIME_RE)) {
    const min = m[3] ?? m[4] ?? (m[5] ? '30' : m[6] ? '15' : m[7] ? '45' : m[8] ?? '0');
    toks.push({ index: m.index, end: m.index + m[0].length, period: m[1] ?? '', h: Number(m[2]), m: Number(min) });
  }
  return toks;
}

// ---------- 时长 ----------

const DUR_PREFIX = '(?:持续|用时|花|共|约|大约|大概)?\\s*';
const DURATIONS = [
  [`(\\d+(?:\\.\\d+)?)\\s*个?\\s*半\\s*(?:小时|钟头|钟)`, (m) => (Number(m[1]) + 0.5) * 60],
  ['半\\s*个?\\s*(?:小时|钟头|钟)', () => 30],
  [`(\\d+(?:\\.\\d+)?)\\s*个?\\s*(?:小时|钟头|钟)(?:\\s*(\\d{1,2})\\s*分(?:钟)?)?`, (m) => Number(m[1]) * 60 + Number(m[2] ?? 0)],
  ['(\\d+)\\s*刻钟', (m) => Number(m[1]) * 15],
  ['(\\d+)\\s*(?:分钟|mins?|minutes?)', (m) => Number(m[1])],
  ['(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*(?:h|hrs?|hours?)(?![a-z])', (m) => Number(m[1]) * 60],
  ['(?<![\\d.])(\\d+)\\s*m(?![a-z])', (m) => Number(m[1])],
].map(([src, fn]) => [new RegExp(`${DUR_PREFIX}${src}(\\s*(?:以后|之后|后))?`, 'i'), fn]);

function extractDuration(s) {
  for (const [re, fn] of DURATIONS) {
    const m = s.match(re);
    if (m) {
      const after = Boolean(m[m.length - 1]);
      return { dur: Math.round(fn(m)), after, s: cut(s, m) };
    }
  }
  return { dur: null, after: false, s };
}

// ---------- 分类 ----------

const CATEGORY_RULES = [
  ['工作', /开会|会议|例会|周会|站会|晨会|评审|周报|日报|月报|需求|开发|代码|编码|上线|发布|部署|联调|测试|bug|修复|客户|汇报|面试|项目|对接|邮件|文档|方案|ppt|报表|复盘|排期|sql|数仓|指标|review|加班|出差/i],
  ['学习', /学习|学|读书|阅读|看书|上课|课程|网课|复习|预习|背单词|单词|英语|日语|练字|论文|教程|刷题|考试|笔记/],
  ['运动', /健身|跑步|晨跑|夜跑|运动|瑜伽|游泳|篮球|足球|羽毛球|乒乓|网球|骑行|锻炼|拉伸|徒步|爬山|撸铁|散步/],
  ['生活', /吃饭|早饭|午饭|晚饭|早餐|午餐|晚餐|做饭|买菜|购物|买|家务|洗衣|打扫|收拾|睡觉|午休|午睡|休息|通勤|接孩子|送孩子|医院|看病|理发|快递|遛狗|洗澡|电话|聚餐|约会/],
];

export function inferCategory(title) {
  for (const [name, re] of CATEGORY_RULES) if (re.test(title)) return name;
  return '';
}

// ---------- 标题 ----------

function cleanTitle(s) {
  let t = s
    .replace(/(?:^|\s)(?:从|自)(?=\s*$)/g, ' ')
    .split(/[\s，,、;；。]+/)
    .filter(Boolean)
    .join(' ')
    .trim();
  for (let i = 0; i < 3; i++) {
    t = t
      .replace(/^(?:我要|我得|我想|我需要|需要|记得|提醒我|然后|再|要|得|和|跟|与|从)\s*/, '')
      .replace(/^[-~到至:]\s*/, '')
      .replace(/\s*(?:的|了|吧|[-~到至])$/, '')
      .trim();
  }
  return t;
}

// ---------- 入口 ----------

/**
 * @param {string} text
 * @param {{ now?: Date, baseDate?: string, startFor?: (date: string) => number }} ctx
 *   baseDate：没写日期时落到哪一天（当前选中的日期）；startFor：没写时间时某天的默认开始分钟
 * @returns {{ title, date, start, end, category, categoryInferred, dateGiven, timeGiven } | { error }}
 */
export function parseQuickAdd(text, ctx = {}) {
  const now = ctx.now ?? new Date();
  const today = toDateKey(now);
  const baseDate = ctx.baseDate ?? today;
  let s = normalize(text);

  let category = '';
  const tag = s.match(/#([^\s#，,。]+)/);
  if (tag) {
    category = tag[1].slice(0, 30);
    s = cut(s, tag);
  }

  const d = extractDate(s, today);
  s = d.s;
  const date = d.date ?? baseDate;

  s = markBareRanges(s);
  const toks = findTimes(s);
  let start = null;
  let end = null;
  let i = 0;
  // 找第一对「时间 分隔符 时间」，否则取第一个时间
  for (; i < toks.length - 1; i++) {
    if (new RegExp(`^\\s*${SEP}\\s*$`).test(s.slice(toks[i].end, toks[i + 1].index))) break;
  }
  if (i < toks.length - 1) {
    const [a, b] = [toks[i], toks[i + 1]];
    start = tokenMinutes(a, a.period);
    end = b.period || a.period ? tokenMinutes(b, b.period || a.period) : tokenMinutes(b, '');
    if (start != null && end != null && end <= start && end + 720 > start && end + 720 <= DAY_MIN) end += 720;
    if (start == null || end == null) start = end = null;
    else s = blank(s, a.index, b.end);
  } else if (toks.length) {
    const a = toks[0];
    const v = tokenMinutes(a, a.period);
    if (v != null) {
      const before = s.slice(0, a.index);
      const until = before.match(/(?:直到|到|至)\s*$/);
      if (until) {
        end = v;
        s = blank(s, a.index - until[0].length, a.end);
      } else {
        start = v;
        s = blank(s, a.index, a.end);
      }
    }
  }

  const du = extractDuration(s);
  s = du.s;
  let dur = du.dur && du.dur > 0 ? du.dur : null;

  const nowWord = s.match(/现在|马上|立刻|立即/);
  if (start == null && du.after && dur && date === today) {
    start = minutesOf(now) + dur; // 「半小时后」：从现在往后推
    dur = null;
  } else if (start == null && nowWord) {
    start = snapUp(minutesOf(now), 5);
    s = cut(s, nowWord);
  }
  const periodWord = s.match(new RegExp(PERIOD));
  if (periodWord) {
    if (start == null && end == null) start = PERIOD_DEFAULT[periodWord[0]];
    s = cut(s, periodWord);
  }

  const title = cleanTitle(s);
  if (!title) return { error: '写上要做的事，比如「明天上午10点 和产品开会 1小时」' };

  const timeGiven = start != null || end != null;
  if (start == null && end != null) start = end - (dur ?? DEFAULT_DURATION);
  if (start == null) start = ctx.startFor ? ctx.startFor(date) : DEFAULT_START;
  start = clamp(Math.round(start), 0, DAY_MIN);
  if (end == null) end = start + (dur ?? DEFAULT_DURATION);
  end = Math.min(end, DAY_MIN);
  if (start >= DAY_MIN) return { error: '开始时间超出当天' };
  if (end <= start) return { error: '结束时间要晚于开始时间' };

  const categoryInferred = !category;
  if (!category) category = inferCategory(title);
  return { title: title.slice(0, 200), date, start, end, category, categoryInferred, dateGiven: Boolean(d.date), timeGiven };
}

/** 单独一个日期词 → 'YYYY-MM-DD'：today / tomorrow / 今天 / 明天 / 周三 / 下周一 / 11月30号 / 2026-12-01；认不出返回 null */
export function parseDateText(text, now = new Date()) {
  const today = toDateKey(now);
  const raw = String(text ?? '').trim().toLowerCase();
  const en = { today: 0, tomorrow: 1, yesterday: -1 }[raw];
  if (en !== undefined) return addDays(today, en);
  if (isValidDateKey(raw)) return raw;
  const d = extractDate(normalize(raw), today);
  if (!d.date) return null;
  return d.s.replace(/早上|晚上/g, '').trim() ? null : d.date;
}

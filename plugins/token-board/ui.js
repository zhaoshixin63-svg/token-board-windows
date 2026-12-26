'use strict';
const $ = (id) => document.getElementById(id),
  key = location.hash.slice(1) || sessionStorage.tb;
if (key) sessionStorage.tb = key;
history.replaceState(null, '', '/');
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = (n) =>
  n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const pct = (n) => (n == null ? '未知' : fmt(n) + '%'),
  time = (t) => (t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : '—'),
  sec = (n) => (n == null ? '—' : fmt(n / 1000) + ' 秒');
const day = (t) => {
  let x = new Date(t);
  return [
    x.getFullYear(),
    String(x.getMonth() + 1).padStart(2, '0'),
    String(x.getDate()).padStart(2, '0'),
  ].join('-');
};
const ago = (n) => {
  let x = new Date();
  x.setDate(x.getDate() - n);
  return day(x);
};
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0),
  total = (x) => x.i + x.o,
  mean = (a) => (a.length ? sum(a, (x) => x) / a.length : null);
const stat = (title, value, unit = '') =>
  `<div class="stat"><span class="sub">${title}</span><b>${value}</b><small>${unit}</small></div>`;
const card = (title, body) => `<section class="card">${title ? `<h2>${title}</h2>` : ''}${body}</section>`;
const table = (labels, rows) =>
  `<div class="scroll"><table><thead><tr>${labels
    .split('|')
    .map((x) => `<th>${x}</th>`)
    .join(
      '',
    )}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length ? '' : '<div class="empty">暂无匹配记录</div>'}`;
const bar = (v, w = 0) =>
  `<div class="bar"><i style="width:${Math.min(100, v || 0)}%"></i><i class="blue" style="width:${Math.min(100, w || 0)}%"></i></div>`;
const pick = (id, labels, current) =>
  `<div class="chips">${Object.entries(labels)
    .map(
      ([k, v]) =>
        `<button data-${id}="${k}" aria-pressed="${k == current}" class="chip ${k == current ? 'on' : ''}">${v}</button>`,
    )
    .join('')}</div>`;
const tabs = {
  duo: '双星协作',
  overview: '会话概览',
  models: '模型与上下文',
  speed: '生成速度',
  usage: '用量历史',
  cost: '费用参考',
};
let tab = 'duo',
  source = 'here',
  period = '30',
  chosen = '',
  page = 0,
  session = '',
  s,
  pref,
  timer,
  loading = false,
  refreshing = false,
  expanded = false;
const active = () => s.choices.find((x) => x.key === session) || {};
function notify(msg) {
  $('toast').textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => ($('toast').textContent = ''), 3600);
}
async function api(name, body = {}) {
  const res = await fetch('/' + name, {
    method: 'POST',
    headers: { 'X-Token-Board': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || '本地连接失效，请重新打开看板');
  return data;
}
function theme() {
  document.documentElement.classList.toggle(
    'dark',
    pref.theme === 'auto' ? matchMedia('(prefers-color-scheme: dark)').matches : pref.theme === 'dark',
  );
  $('theme').textContent = { light: '浅色', dark: '深色', auto: '跟随系统' }[pref.theme];
}
const pools = () => (s.acc?.pools?.length ? s.acc.pools : s.pools);
const windows = (p) =>
  p?.windows.filter((x) => x.left != null && (!x.reset || x.reset * 1000 > Date.now())) || [];
function left(p) {
  if (!p) return null;
  let a = windows(p);
  if (p.stop && (!p.windows.length || a.length)) return 0;
  return a.length ? Math.min(...a.map((x) => x.left)) : null;
}
const poolFor = (m) => pools().find((x) => x.id === m) || pools().find((x) => x.id === s.maps[m]?.id);
function status(m) {
  const p = poolFor(m),
    n = left(p);
  if (s.models[m]?.denied) return '<span class="badge bad">无权限 · 上次明确拒绝</span>';
  if (n == null) return '<span class="sub">未知</span>';
  return `<span class="badge ${n <= pref.warn ? 'bad' : ''}">${n === 0 ? '已耗尽' : pct(n)}</span> <small>${esc(p.id)}${p.id === m ? '' : ' · 共享参考'}</small>`;
}
function quota() {
  let ps = pools(),
    cur = poolFor(active().model) || ps.find((x) => x.id === 'codex') || ps[0],
    n = left(cur);
  $('pool').innerHTML =
    `<span class="ring" style="--p:${n || 0}%"></span>${esc(cur?.id || '额度')} 余 ${pct(n)} ▾`;
  const low = ps.filter((p) => left(p) != null && left(p) <= pref.warn);
  $('warn').innerHTML = low.length
    ? `<div class="alert">低额度提醒　${low.map((x) => esc(x.id) + ' 剩余 ' + pct(left(x))).join('　')}</div>`
    : '';
  if ($('pools').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  $('pools').innerHTML =
    `<div class="line"><h3>账号额度池</h3><span class="sub">${s.acc?.pools?.length ? '账号刷新于 ' + time(s.acc.at) : '本地历史快照 · 可能已过时'}　${esc(s.acc?.plan || '')}</span><div class="spacer"></div><label>低于或等于 <input id="threshold" type="number" min="0" max="100" value="${pref.warn}"> % 提醒</label><button data-action="warn">保存</button></div>` +
    ps
      .map(
        (p) =>
          `<div class="divider"></div><h3>${esc(p.name || p.id)}　${pct(left(p))} 剩余　<small>${p.at ? time(p.at) : ''} ${p.stop ? '服务报告已达限制' : ''}</small></h3><div class="two">` +
          [...new Set([300, 10080, ...p.windows.map((x) => x.minutes)])]
            .map((m) => {
              let x = p.windows.find((v) => v.minutes === m),
                v = windows(p).includes(x) ? x.left : null;
              return `<div><div class="line row"><b>${m === 300 ? '5 小时' : m === 10080 ? '每周' : fmt(m) + ' 分钟'}</b><span class="spacer"></span>${x ? (v == null ? '待刷新' : pct(v)) : '未提供'}</div>${bar(v)}<small>重置时间　${time(x?.reset * 1000)}</small></div>`;
            })
            .join('') +
          '</div>',
      )
      .join('') +
    `<p class="sub block">圆环取所示额度池各有效时段的最低剩余值。模型关联来自本地请求回报，不能据此确认模型访问权限。${ps.length ? '' : '尚无可用额度数据。'}</p>`;
}
function context() {
  const a = active(),
    x = a.last,
    m = x?.model || a.model,
    b = x?.budget,
    n = x?.n,
    goal = pref.goals[m],
    ratio = b && n != null ? (100 * n) / b : null;
  return card(
    '',
    `<div class="line"><h3>当前上下文</h3><span class="badge">${esc(m || '待采集')}</span><div class="spacer"></div><span class="sub">最近一次完成的请求</span></div>
 <div class="line block"><span class="amount">${fmt(n)}</span><span class="sub"> / ${fmt(b)} Token</span><div class="spacer"></div><b class="accent">${pct(ratio)}</b></div>
 ${bar((100 * x?.i) / b, (100 * x?.o) / b)}<div class="legend"><span>● 输入 ${fmt(x?.i)}　<em>● 输出 ${fmt(x?.o)}</em></span><span>已缓存 ${fmt(x?.c)}</span></div>
 <div class="divider"></div><div class="two">${stat('可用空间估计', b ? fmt(Math.max(0, b - n)) : '—', '按请求预算计算')}${stat('已保存监控目标', goal ? fmt(goal) : '自动', goal && n != null ? (goal >= n ? '目标内剩余 ' + fmt(goal - n) : '超过目标 ' + fmt(n - goal)) : '跟随实际预算')}</div>
 <div class="line block"><small>${time(x?.at)}</small><div class="spacer"></div><button data-tab="models">调整监控目标 →</button></div>${n > goal ? '<div class="alert">已超过自定义监控目标</div>' : ''}`,
  );
}
const speed = (x) => (x?.ms ? (1000 * x.o) / x.ms : null);
function overview() {
  const a = s.rows.filter((x) => x.session === session),
    x = a.find((x) => x.ms),
    today = s.rows.filter((x) => day(x.at) === ago(0));
  return (
    `<div class="grid">${context()}${card('本次会话', `<span class="sub">累计处理 Token · 含重复输入</span><div class="amount">${fmt(sum(a, total))}</div><div class="two">${stat('输入', fmt(sum(a, (x) => x.i)))}${stat('输出', fmt(sum(a, (x) => x.o)))}</div><div class="divider"></div><div class="line">请求次数<span class="spacer"></span><b>${fmt(sum(a, (x) => x.requests))}</b></div><div class="line row">今日同账号本机<span class="spacer"></span><b>${fmt(sum(today, total))}</b></div><small>累计值包含缓存命中，不能直接用于计算剩余空间。</small>`)}</div>` +
    card(
      '最近完成的一轮　<small>' + esc(x?.model || '等待完成') + '</small>',
      `<div class="nums">${stat('平均输出速度', fmt(speed(x)), 'Token / 秒')}${stat('首字延迟', sec(x?.tt))}${stat('整轮耗时', sec(x?.ms))}${stat('本轮输出', fmt(x?.o), '含推理 Token')}</div><div class="line"><small>含工具执行和等待时间</small><div class="spacer"></div><button data-tab="speed">查看历史对比 →</button></div>`,
    ) +
    `<p class="sub">按最近一次请求的输入与输出合计估算上下文。尚未提交的输入、压缩和工具结果可能改变下一次请求的占用。</p>`
  );
}
function models() {
  const list = Object.keys(s.models).sort((a, b) => (b === active().model) - (a === active().model));
  return card(
    '按模型设置上下文',
    `<p class="sub">监控目标只用于提醒，不改写模型请求或增加可用空间。自动模式跟随日志中的请求预算。目录值是客户端模型目录中的默认长度。</p><div class="block"></div>` +
      table(
        '模型|额度余量|目录值|最近请求预算|监控目标|操作',
        list.map((m) => {
          const val = pref.goals[m],
            id = esc(m);
          return [
            id + (active().model === m ? '　●' : ''),
            status(m),
            fmt(s.models[m].size),
            fmt(
              s.choices.find((x) => x.last?.model === m)?.last.budget ??
                s.rows.find((x) => x.model === m)?.budget,
            ),
            `<select aria-label="预设" data-preset="${id}"><option value="">预设</option>${[32000, 64000, 128000, 200000, 272000, 500000, 872000, 1000000].map((n) => `<option value="${n}">${n / 1000}K</option>`).join('')}</select> <input aria-label="自定义目标" type="number" min="1" max="100000000" placeholder="自动" value="${val || ''}">`,
            `<button data-goal="${id}">保存</button> <button data-reset="${id}">恢复默认</button>`,
          ];
        }),
      ) +
      `<p class="block sub">额度关联以各模型最近回报为准。未使用过的模型显示未知。无权限仅依据本机最近明确的模型拒绝记录。</p>`,
  );
}
function speeds() {
  let a = s.rows.filter((x) => x.ms && x.o),
    x = a.find((x) => x.session === session),
    prev = a.filter((y) => y.model === x?.model && y.at < x.at),
    baseline = mean(prev.map(speed)),
    v = speed(x);
  const group = Object.groupBy(a, (y) => y.model),
    trend = prev
      .slice(0, 19)
      .reverse()
      .concat(x ? [x] : []),
    peak = Math.max(...trend.map(speed), 1);
  return (
    card(
      '本机速度对比',
      `<div class="line"><span class="badge">${esc(x?.model || '暂无已完成轮次')}</span><span class="sub">所选会话最近完成的一轮</span></div><div class="nums">${stat('平均输出 · Token / 秒', fmt(v))}${stat('同模型此前平均', fmt(baseline), prev.length + ' 轮')}${stat('相对变化', baseline ? pct((v / baseline - 1) * 100) : '—')}${stat('首字延迟', sec(x?.tt))}</div>` +
        (trend.length
          ? `<div class="spark">${trend.map((y) => `<i title="${time(y.at)} · ${fmt(speed(y))} Token/s" style="height:${(100 * speed(y)) / peak}%"></i>`).join('')}</div><div class="legend"><span>同模型最近 ${trend.length} 轮</span><span>蓝色为本轮</span></div>`
          : '') +
        '<p class="sub block">输出含推理与工具调用，速度为整轮输出除以总耗时。首字取客户端首 Token 计时，可能早于可见文字。</p>',
    ) +
    card(
      '各模型平均表现',
      table(
        '模型|完成轮数|Token / 秒|首字延迟|耗时|平均输出',
        Object.entries(group).map(([m, r]) => [
          esc(m),
          r.length,
          fmt(mean(r.map(speed))),
          sec(mean(r.map((y) => y.tt).filter((n) => n != null))),
          sec(mean(r.map((y) => y.ms))),
          fmt(mean(r.map((y) => y.o))),
        ]),
      ),
    ) +
    card(
      '本机最近 30 轮',
      table(
        '时间|模型|Token / 秒|首字延迟|总耗时|输出 Token',
        a.slice(0, 30).map((y) => [time(y.at), esc(y.model), fmt(speed(y)), sec(y.tt), sec(y.ms), fmt(y.o)]),
      ),
    )
  );
}
const ranges = { 1: '今天', 7: '7 天', 30: '30 天', 90: '90 天', month: '本月', all: '全部' };
function inRange(date) {
  return (
    period === 'all' ||
    (period === 'month'
      ? date.slice(0, 7) === ago(0).slice(0, 7)
      : date >= ago(+period - 1) && date <= ago(0))
  );
}
function merged() {
  const ids = new Set(s.rows.map((x) => x.id)),
    other = s.imports.filter((x) => !ids.has(x.id));
  return (
    source === 'old'
      ? s.legacy
      : source === 'other'
        ? other
        : source === 'combined'
          ? [...s.rows, ...other]
          : s.rows
  ).sort((a, b) => b.at - a.at);
}
function heat(map) {
  const offset = (new Date().getDay() + 6) % 7,
    first = 51 * 7 + offset,
    max = Math.max(1, ...Object.values(map));
  let squares = '';
  const color = (n) =>
    `color-mix(in srgb,var(--accent) ${n ? Math.round(20 + 80 * Math.sqrt(n / max)) : 0}%,var(--grid))`;
  for (let i = first; i >= 0; i--) {
    const dt = ago(i),
      n = map[dt],
      label = dt + ' · ' + fmt(n) + ' Token';
    squares += `<button data-date="${dt}" class="${chosen === dt ? 'chosen' : ''}" title="${label}" aria-label="${label}" style="background:${color(n)}"></button>`;
  }
  return `<div class="scroll"><div class="heat">${squares}</div></div><div class="legend"><span>${ago(first)} 至今天 · 点击查看当天</span><span>无记录　${[0, 0.05, 0.25, 0.55, 1].map((x) => `<i class="square" style="background:${color(x * max)}"></i>`).join(' ')}　多</span></div>`;
}
function usage() {
  let cloud = source === 'cloud',
    all = merged(),
    days = s.acc?.days || [],
    map = Object.create(null);
  if (cloud) {
    for (let x of days) map[x.date] = x.n;
  } else
    for (let x of all) {
      let k = day(x.at);
      map[k] = (map[k] || 0) + total(x);
    }
  let filter = (k) => (chosen ? k === chosen : inRange(k)),
    dates = Object.keys(map).filter(filter).sort().reverse(),
    list = all.filter((x) => filter(day(x.at))),
    n = sum(dates, (k) => map[k]);
  let count = cloud ? dates.length : list.length,
    pg = Math.max(1, Math.ceil(count / 20));
  page = Math.min(page, pg - 1);
  let part = (cloud ? dates : list).slice(page * 20, page * 20 + 20);
  let progress = s.progress;
  return (
    card(
      '',
      pick(
        'source',
        {
          here: '本机',
          cloud: '账号汇总',
          other: '其他设备导入',
          combined: '合并去重',
          old: '旧版未归属',
        },
        source,
      ) +
        `<div class="line block">${pick('period', ranges, chosen ? '' : period)}${chosen ? `<button data-period="${period}">${chosen} ×</button>` : ''}</div>
 <div class="nums">${stat('所选记录 · Token', dates.length ? fmt(n) : '—')}${stat('活跃天数', dates.filter((k) => map[k] > 0).length)}${cloud ? stat('账号累计', fmt(s.acc?.lifetime)) + stat('返回的日期数', days.length) : stat('输入', fmt(sum(list, (x) => x.i))) + stat('输出', fmt(sum(list, (x) => x.o)))}</div>` +
        `<p class="sub">${cloud ? '当前 CLI 登录账号的服务端汇总，可能有延迟。按接口原日期显示，未提供设备归属或逐轮明细。请勿与本机数据相加。' : source === 'old' ? '早期日志缺少账号标识，可能含不同账号，单独统计，不参与合并或导出。' : '使用本机时区，按每轮最近一次请求归日。合并按记录 ID 去重，本机优先。'}</p><div class="divider"></div><h3>活跃热力图 · 52 周</h3>${heat(map)}`,
    ) +
    card(
      '记录明细',
      cloud
        ? table(
            '接口日期|Token',
            part.map((k) => [esc(k), fmt(map[k])]),
          ) + pager(pg)
        : table(
            '最近请求|设备|会话|模型|输入|缓存命中|输出|合计',
            part.map((r) => [
              time(r.at),
              r.device?.slice(0, 6) || '本机',
              r.session.slice(0, 6),
              esc(r.model),
              fmt(r.i),
              fmt(r.c),
              fmt(r.o),
              fmt(total(r)),
            ]),
          ) + pager(pg),
    ) +
    card(
      '本地数据与设备',
      `<div class="line"><button data-action="archive" ${progress?.running ? 'disabled' : ''}>${progress?.running ? '正在扫描' : '读取压缩及归档历史'}</button><small>${progress ? progress.done + ' / ' + progress.total + ' 文件' : '默认只读取未压缩的活动日志'}　失败 ${s.errors}</small></div>
 <div class="line block"><button data-action="export">导出本机明细</button><button data-action="import">导入其他设备</button><button data-action="clear">清空导入</button><small>本机 ${s.device.slice(0, 6)} · 已导入 ${s.imports.length} 条</small></div>
 <p class="sub block">在另一台电脑安装并导出，回到本机导入同账号、同工作空间的 JSON。文件含匿名标识、模型、时间和用量，请妥善保管。仅导入可信文件，账号标识匹配不验证文件真实性。</p>`,
    )
  );
}
function pager(pg) {
  return `<div class="line block"><button data-page="-1" ${page === 0 ? 'disabled' : ''}>上一页</button>${page + 1} / ${pg}<button data-page="1" ${page + 1 >= pg ? 'disabled' : ''}>下一页</button></div>`;
}
const prices = {
  'gpt-6.3-astra': [8, 0.4, 40, 10],
  'gpt-6.2-astra': [8, 0.4, 40, 10],
  'gpt-6.2-sol': [2, 0.1, 10, 2.5],
  'gpt-6.1-terra': [1, 0.05, 5, 1.25],
  'gpt-6-luna': [0.1, 0.01, 0.5, 0.125],
};
function amount(r, p) {
  let [i, c, w, o] = r.long;
  return (
    ((r.i - r.c - r.w + i - c - w) * p[0] + (r.c + c) * p[1] + (r.o + o * 0.5) * p[2] + (r.w + w) * p[3]) /
    1e6
  );
}
const usd = (v) => (v == null ? '—' : '$' + v.toFixed(4));
function cost() {
  const rows = s.rows.filter((x) => inRange(day(x.at))),
    groups = Object.groupBy(rows, (x) => x.model),
    rates = { ...prices, ...pref.prices },
    covered = rows.filter((x) => rates[x.model]),
    n = sum(covered, (x) => amount(x, rates[x.model]));
  let compare = period === 'month' && pref.monthly != null && covered.length === rows.length && rows.length;
  return (
    card(
      '本机用量 · API 费用参考',
      pick('period', ranges, period) +
        `<div class="nums">${stat('估算费用', covered.length ? usd(n) : '—', '美元 · 已定价部分')}${stat('计价覆盖', covered.length + ' / ' + rows.length, '记录数')}${stat('订阅月费', usd(pref.monthly), '手动设置')}${stat('估算减月费', compare ? usd(n - pref.monthly) : '—', '仅本月全覆盖时比较')}</div>
 <div class="line"><label>月费（美元） <input id="monthly" min="0" step="0.01" type="number" value="${pref.monthly ?? ''}"></label><button data-action="monthly">保存并查看本月</button></div><p class="sub block">仅按已采集记录折算，不代表实际订阅扣费、账单或节省额。月费为整月金额，本月用量截至当前。</p>`,
    ) +
    card(
      '费用明细',
      table(
        '模型|输入|其中缓存命中|其中缓存写入|输出|估算美元',
        Object.entries(groups).map(([m, g]) => [
          esc(m),
          ...['i', 'c', 'w', 'o'].map((k) => fmt(sum(g, (r) => r[k]))),
          rates[m] ? usd(sum(g, (r) => amount(r, rates[m]))) : '未定价',
        ]),
      ),
    ) +
    card(
      '单价设置 · 美元 / 百万 Token',
      table(
        '模型|普通输入|缓存读取|输出|缓存写入|操作',
        Object.keys(s.models).map((m) => [
          esc(m),
          ...[0, 1, 2, 3].map(
            (i) =>
              `<input class="price" type="number" step="any" min="0" value="${rates[m]?.[i] ?? ''}" placeholder="待填">`,
          ),
          `<button data-price="${esc(m)}">保存</button> <button data-default="${esc(m)}">重置</button>`,
        ]),
      ) +
        '<p class="sub block">按 OpenAI API Standard 文本价格快照，缓存写入按 30 分钟档。单次输入超过 272,000 时整次输入类价格 ×2，输出 ×1.5。手动单价沿用相同规则。不含工具费、加速档、音频、税费或折扣。</p>',
    )
  );
}
function draw() {
  if (!s) return;
  theme();
  quota();
  $('tabs').innerHTML = Object.entries(tabs)
    .map(([id, label]) => `<button data-tab="${id}" class="${tab === id ? 'active' : ''}">${label}</button>`)
    .join('');
  if (!$('thread').matches(':focus'))
    $('thread').innerHTML =
      s.choices
        .map(
          (x) =>
            `<option value="${x.key}" ${session === x.key ? 'selected' : ''}>${x.key === s.target ? (s.bound ? '当前会话' : '最近会话') : '会话'} · ${esc(x.model)} · ${x.key.slice(0, 6)}</option>`,
        )
        .join('') || '<option>无匹配桌面会话</option>';
  $('scope').textContent =
    (s.scope ? '已按会话账号隔离' : '缺少账号标识 · 仅未归属记录') + '　·　' + s.choices.length + ' 个会话';
  for (let k of Object.keys(tabs)) $(k).hidden = k !== tab;
  if (tab === 'duo') twin.mount();
  else $(tab).innerHTML = { overview, models, speed: speeds, usage, cost }[tab]();
  $('foot').textContent =
    '本地会话每 8 秒读取一次 · 账号每 5 分钟刷新 · 双星任务经确认后发送给对应服务 · 关闭面板后服务自动退出';
}
async function load(force = false) {
  if (loading) return;
  loading = true;
  try {
    s = await api('data');
    pref = s.prefs;
    if (!s.choices.some((x) => x.key === session)) session = s.target;
    $('stamp').textContent = '本机 · ' + new Date().toLocaleTimeString('zh-CN');
    if (
      force ||
      tab === 'overview' ||
      tab === 'speed' ||
      (tab === 'usage' && (s.progress?.running || expanded))
    )
      draw();
    else if (tab === 'models') {
      quota();
      for (const b of $('models').querySelectorAll('[data-goal]'))
        b.closest('tr').cells[1].innerHTML = status(b.dataset.goal);
    } else quota();
    expanded = !!s.progress?.running;
  } finally {
    loading = false;
  }
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  $('refresh').disabled = true;
  $('refresh').textContent = '刷新中…';
  try {
    const acc = await api('refresh');
    s.acc = acc;
    if (!acc.pools.length || acc.lifetime == null) notify('部分账号数据未返回，额度可回退到本地快照');
    if (tab === 'models' || tab === 'cost') {
      quota();
      for (const b of $('models').querySelectorAll('[data-goal]'))
        b.closest('tr').cells[1].innerHTML = status(b.dataset.goal);
    } else draw();
  } finally {
    refreshing = false;
    $('refresh').disabled = false;
    $('refresh').textContent = '↻ 刷新';
  }
}
async function save(next) {
  pref = await api('save', next);
  s.prefs = pref;
  draw();
  notify('已保存到本机');
}
async function click(e) {
  let b = e.target.closest('button');
  if (!b || !s) return;
  if (b.dataset.duo) return twin.action(b);
  let d = b.dataset,
    next = structuredClone(pref);
  if (b.id === 'pool') {
    $('pools').hidden = !$('pools').hidden;
    quota();
    return;
  }
  if (b.id === 'refresh') {
    if (tab === 'duo') void api('sync-ag').catch((e) => notify(e.message));
    await load(true);
    await refresh();
    draw();
    return;
  }
  if (b.id === 'theme') {
    next.theme = { auto: 'dark', dark: 'light', light: 'auto' }[pref.theme];
    return save(next);
  }
  if (d.tab) {
    tab = d.tab;
    window.scrollTo(0, 0);
  }
  if (d.source || d.period || d.date) {
    source = d.source || source;
    period = d.period || period;
    chosen = d.date || '';
    page = 0;
  }
  if (d.page) page += Number(d.page);
  if (d.goal || d.reset) {
    if (d.goal) next.goals[d.goal] = Number(b.closest('tr').querySelector('input').value);
    else delete next.goals[d.reset];
    return save(next);
  }
  if (d.price || d.default) {
    if (d.price)
      next.prices[d.price] = [...b.closest('tr').querySelectorAll('input')].map((x) =>
        x.value === '' ? null : Number(x.value),
      );
    else delete next.prices[d.default];
    return save(next);
  }
  switch (d.action) {
    case 'monthly':
      next.monthly = $('monthly').value === '' ? null : Number($('monthly').value);
      period = 'month';
      return save(next);
    case 'warn':
      next.warn = $('threshold').value === '' ? null : Number($('threshold').value);
      return save(next);
    case 'archive':
      await api('history');
      expanded = true;
      return load(true);
    case 'clear':
      if (confirm('清空本机保存的其他设备导入记录？')) {
        await api('clear');
        return load(true);
      }
      return;
    case 'export': {
      let x = await api('export'),
        a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(x)], { type: 'application/json' }));
      a.download = 'TokenBoard-' + s.device.slice(0, 6) + '-' + ago(0) + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      return;
    }
    case 'import':
      $('upload').click();
      return;
  }
  draw();
}
const safe =
  (f) =>
  (...args) =>
    Promise.resolve()
      .then(() => f(...args))
      .catch((e) => notify(e.message));
document.addEventListener('click', safe(click));
$('thread').onchange = (e) => {
  session = e.target.value;
  draw();
};
$('upload').onchange = safe(async (e) => {
  let f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 20e6) throw Error('文件超过 20 MB');
  let r = await api('import', JSON.parse(await f.text()));
  source = 'other';
  tab = 'usage';
  page = 0;
  chosen = '';
  period = 'all';
  await load(true);
  notify('新增 ' + r.count + ' 条，重复记录已合并');
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.preset && e.target.value) e.target.nextElementSibling.value = e.target.value;
});
safe(async () => {
  await load(true);
  await refresh();
})();
setInterval(
  safe(() => load()),
  8000,
);
setInterval(safe(refresh), 300000);

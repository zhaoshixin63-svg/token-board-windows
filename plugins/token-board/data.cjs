'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto'),
  z = require('node:zlib'),
  rl = require('node:readline'),
  cp = require('node:child_process');
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const dir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'TokenBoard', 'data');
const thread = process.env.CODEX_THREAD_ID || '';
const hash = (x) => crypto.createHash('sha256').update(String(x)).digest('hex').slice(0, 24);
const read = (p, d) => {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return d;
  }
};
function save(p, x) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  let tmp = p + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(x));
  fs.renameSync(tmp, p);
}
const int = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : 0);
function limits(p) {
  return {
    id: p.limitId || p.limit_id || 'codex',
    name: p.limitName || p.limit_name || '',
    stop: !!(
      p.spendControlReached ||
      p.spend_control_reached ||
      p.rateLimitReachedType ||
      p.rate_limit_reached_type
    ),
    windows: [p.primary, p.secondary].filter(Boolean).map((w) => {
      let used = w.usedPercent ?? w.used_percent;
      return {
        minutes: w.windowDurationMins ?? w.window_minutes,
        left: Number.isFinite(used) ? Math.max(0, Math.min(100, 100 - used)) : null,
        reset: w.resetsAt ?? w.resets_at ?? null,
      };
    }),
  };
}
function cloud() {
  return new Promise((resolve) => {
    let exe = path.join(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin', 'codex.exe');
    const child = cp.spawn(
      fs.existsSync(exe) ? exe : 'codex.exe',
      ['app-server', '--listen', 'stdio://'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    let data = { at: Date.now(), pools: [], days: [], lifetime: null },
      pending = 2,
      done = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      resolve(data);
    };
    const timer = setTimeout(end, 20000);
    child.on('error', end).on('exit', end);
    child.stdin.on('error', end);
    const send = (method, id, params = {}) =>
      child.stdin.write(JSON.stringify({ method, id, params }) + '\n');
    rl.createInterface({ input: child.stdout }).on('line', (l) => {
      try {
        let { id, result: r } = JSON.parse(l);
        if (id === 0 && r) {
          send('account/rateLimits/read', 1);
          send('account/usage/read', 2);
        }
        if (id === 1 || id === 2) {
          if (id === 1 && r) {
            let all = Object.values(r.rateLimitsByLimitId || {});
            if (r.rateLimits && !all.some((x) => x.limitId === r.rateLimits.limitId))
              all.push(r.rateLimits);
            data.pools = all.filter(Boolean).map(limits);
            data.plan = r.rateLimits?.planType;
          }
          if (id === 2 && r) {
            data.lifetime = r.summary?.lifetimeTokens ?? null;
            data.days = (r.dailyUsageBuckets || [])
              .map((x) => ({ date: x.startDate, n: x.tokens }))
              .sort((a, b) => b.date.localeCompare(a.date));
          }
          if (!--pending) end();
        }
      } catch {}
    });
    send('initialize', 0, {
      clientInfo: { name: 'token_board', version: '1.0.0' },
      capabilities: { experimentalApi: true },
    });
  });
}
function files(folder) {
  let out = [];
  try {
    for (let e of fs.readdirSync(folder, { withFileTypes: true })) {
      let p = path.join(folder, e.name);
      if (e.isDirectory()) out.push(...files(p));
      else if (e.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(e.name)) out.push(p);
    }
  } catch {}
  return out;
}
async function parse(file) {
  const input = fs.createReadStream(file),
    stream = file.endsWith('.zst') ? input.pipe(z.createZstdDecompress()) : input;
  if (stream !== input) input.on('error', (e) => stream.destroy(e));
  let s = { rows: [], pools: {}, map: {}, denied: {}, budget: null, last: null },
    model = '未知',
    turn = '',
    row,
    seq = 0,
    prev = '',
    hasRecords = false,
    started = 0,
    rawSeen = new Set(),
    compact = false;
  const add = (u, at, m, id) => {
    if (!u || rawSeen.has(id)) return;
    rawSeen.add(id);
    const i = int(u.input_tokens),
      o = int(u.output_tokens),
      c = Math.min(i, int(u.cached_input_tokens)),
      w = Math.min(i - c, int(u.cache_write_input_tokens));
    if (!i && !o) return;
    if (!row || row.model !== m || row.turn !== turn) {
      row = {
        id: hash(s.key + turn + m + seq++),
        turn,
        model: m,
        at,
        i: 0,
        c: 0,
        w: 0,
        o: 0,
        r: 0,
        requests: 0,
        ms: null,
        tt: null,
        long: [0, 0, 0, 0],
      };
      s.rows.push(row);
    }
    row.at = at;
    row.budget = s.budget;
    row.i += i;
    row.o += o;
    row.c += c;
    row.w += w;
    row.r += int(u.reasoning_output_tokens);
    row.requests++;
    if (i > 272000) [i, c, w, o].forEach((v, j) => (row.long[j] += v));
    s.last = { n: int(u.total_tokens) || i + o, i, o, c, at, model: m, budget: s.budget };
    compact = false;
    s.denied[m] = false;
  };
  try {
    for await (let l of rl.createInterface({ input: stream, crlfDelay: Infinity })) {
      if (
        !/^\s*\{.{0,170}?"type"\s*:\s*"(session_meta|event_msg|turn_context|token_usage_record|compacted)"/.test(
          l,
        )
      )
        continue;
      let j;
      try {
        j = JSON.parse(l);
      } catch {
        continue;
      }
      let a = j.payload || {},
        k = j.type === 'event_msg' ? a.type : j.type,
        at = Date.parse(j.timestamp);
      if (k === 'session_meta') {
        if (!/codex desktop|chatgpt/i.test(a.originator || '') || a.source?.subagent) return null;
        s.key = hash(a.id || a.session_id || file);
        s.active = !!thread && [a.id, a.session_id].includes(thread);
        s.scope =
          a.creator_account_id && a.creator_user_id
            ? hash([a.creator_user_id, a.creator_account_id].join('|'))
            : '';
      }
      if (!s.key) continue;
      if (k === 'task_started') {
        turn = hash(a.turn_id || at);
        started = a.started_at * 1000 || at;
        row = null;
        s.budget = a.model_context_window || null;
      }
      if (k === 'turn_context') {
        model = a.model || model;
        s.model = model;
        turn = hash(a.turn_id || turn);
      }
      if (k === 'compacted' || k === 'context_compacted') {
        s.last = null;
        compact = true;
      }
      if (k === 'token_usage_record') {
        hasRecords = true;
        add(a.usage, at, a.model || model, a.response_id || at);
      }
      if (k === 'token_count') {
        const info = a.info,
          p = a.rate_limits;
        if (info) {
          let sig = JSON.stringify(info.total_token_usage || info.last_token_usage);
          if (!hasRecords && sig !== prev && !compact)
            add(info.last_token_usage, at, model, at + '-' + sig);
          if (compact && sig !== prev && !hasRecords) compact = false;
          prev = sig;
          s.budget = info.model_context_window || s.budget;
          if (s.last && s.last.at >= started && s.last.model === model) {
            s.last.budget = s.budget;
            if (row) row.budget = s.budget;
          }
        }
        if (p) {
          let v = limits(p);
          s.pools[v.id] = { ...v, at };
          if (info && model !== '未知' && s.last && s.last.at >= started)
            s.map[model] = { id: v.id, at };
        }
      }
      if (
        k === 'error' &&
        (/model[_ ](access_denied|not_allowed|permission_denied)/i.test(
          JSON.stringify(a.codex_error_info),
        ) ||
          /do not have access to (this|the) model|model is not supported when using codex with|model is not enabled for your (account|workspace)/i.test(
            a.message || '',
          ))
      )
        s.denied[model] = true;
      if (k === 'task_complete' && row) {
        row.ms = int(a.duration_ms) || (a.completed_at * 1000 || at) - started || null;
        row.tt = Number.isFinite(a.time_to_first_token_ms) ? a.time_to_first_token_ms : null;
        if (row.ms <= 0) row.ms = null;
      }
    }
  } finally {
    stream.destroy();
    input.destroy();
  }
  return s.key ? s : null;
}
let cache = new Map(),
  busy = false,
  progress = null,
  errors = 0;
async function load(p, archive = false) {
  try {
    const st = fs.statSync(p),
      sig = st.size + ':' + st.mtimeMs;
    if (cache.get(p)?.sig === sig) return;
    const dest = path.join(dir, 'metrics-v2', hash(p) + '.json');
    let cached = archive ? read(dest, null) : null;
    let data = cached?.sig === sig ? cached.data : await parse(p);
    if (data) data.active = !!thread && p.includes(thread);
    cache.set(p, { sig, data });
    if (archive && cached?.sig !== sig) save(dest, { sig, data });
  } catch {
    errors++;
  }
}
const live = () => files(path.join(home, 'sessions'));
async function scan() {
  if (busy) return;
  busy = true;
  try {
    for (let f of live().filter((f) => !f.endsWith('.zst'))) await load(f);
  } finally {
    busy = false;
  }
}
async function history() {
  if (progress?.running) return;
  let paths = [
    ...live().filter((p) => p.endsWith('.zst')),
    ...files(path.join(home, 'archived_sessions')),
  ]
    .sort()
    .reverse();
  progress = { running: true, total: paths.length, done: 0 };
  try {
    for (let p of paths) {
      await load(p, true);
      progress.done++;
    }
  } finally {
    progress.running = false;
  }
}
function state() {
  let sessions = [...cache.values()]
    .map((x) => x.data)
    .filter(Boolean)
    .sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0));
  let target = sessions.find((x) => x.active) || (!thread ? sessions[0] : null);
  let selected = sessions.filter((x) => x.scope === target?.scope);
  let models = {},
    maps = {},
    pools = {},
    seen = new Set(),
    rows = [],
    choices = [];
  const catalog = read(path.join(home, 'models_cache.json'), {}).models || [];
  for (let m of catalog)
    if (m.visibility === 'list') models[m.slug] = { size: m.context_window, max: m.max_context_window };
  for (let s of selected) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    let { key, model, budget, last } = s;
    choices.push({ key, model, budget, last });
    for (let row of s.rows) {
      models[row.model] ??= {};
      rows.push({ ...row, session: key });
    }
    for (let [m, k] of Object.entries(s.map)) if (!maps[m] || maps[m].at < k.at) maps[m] = k;
    for (let [m, d] of Object.entries(s.denied))
      if (models[m] && models[m].denied == null) models[m].denied = d;
    for (let [k, v] of Object.entries(s.pools)) if (!pools[k] || pools[k].at < v.at) pools[k] = v;
  }
  rows.sort((a, b) => b.at - a.at);
  const legacy = target?.scope
    ? sessions.filter((x) => !x.scope).flatMap((x) => x.rows.map((r) => ({ ...r, session: x.key })))
    : [];
  return {
    scope: target?.scope || '',
    target: target?.key,
    bound: !!thread,
    models,
    maps,
    pools: Object.values(pools),
    rows,
    legacy,
    choices,
    progress,
    errors,
    skipped: sessions.length - selected.length,
  };
}
module.exports = { cloud, scan, history, state, dir, hash, read, save, parse, limits };

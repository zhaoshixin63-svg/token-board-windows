'use strict';
const d = require('./data.cjs'),
  path = require('node:path'),
  fs = require('node:fs'),
  http = require('node:http'),
  cp = require('node:child_process'),
  crypto = require('node:crypto');
const file = (name) => path.join(d.dir, name + '.json');
const key = () => crypto.randomBytes(24).toString('hex');
const validID = (s) => typeof s === 'string' && /^[0-9a-f]{24}$/.test(s);
const validModel = (s) =>
  typeof s === 'string' && /^[a-zA-Z0-9][\w.-]{0,95}$/.test(s) && !Object.hasOwn(Object.prototype, s);
const validNum = (n) => Number.isSafeInteger(n) && n >= 0 && n < 1e12;
function sanitizedRows(x, scope) {
  if (
    !scope ||
    x.scope !== scope ||
    x.format !== 1 ||
    !validID(x.device) ||
    !Array.isArray(x.rows) ||
    x.rows.length > 50000
  )
    throw Error('账号、工作空间或文件格式不匹配');
  return x.rows.map((a) => {
    let b = { device: x.device };
    for (let k of ['turn', 'session', 'id']) {
      if (!validID(a[k])) throw Error('无效记录');
      b[k] = a[k];
    }
    for (let k of ['i', 'o', 'c', 'w', 'r', 'requests', 'ms', 'tt', 'at']) {
      let v = a[k];
      if (
        k === 'at'
          ? !Number.isSafeInteger(v) || v < 1e12 || v > Date.now() + 86400000
          : !(validNum(v) || (['ms', 'tt'].includes(k) && v === null))
      )
        throw Error('无效数值');
      b[k] = v;
    }
    if (
      !validModel(a.model) ||
      a.c + a.w > a.i ||
      !Array.isArray(a.long) ||
      a.long.length !== 4 ||
      !a.long.every(validNum) ||
      a.long.some((n, i) => n > [a.i, a.c, a.w, a.o][i]) ||
      a.long[1] + a.long[2] > a.long[0] ||
      a.i - a.long[0] < a.c + a.w - a.long[1] - a.long[2]
    )
      throw Error('无效模型或 Token 数');
    return { ...b, long: a.long, model: a.model };
  });
}
function settings(a) {
  const b = { warn: 15, monthly: null, goals: {}, prices: {}, theme: 'auto' };
  if (
    !validNum(a.warn) ||
    a.warn > 100 ||
    !(a.monthly === null || (Number.isFinite(a.monthly) && a.monthly >= 0 && a.monthly <= 1e6))
  )
    throw Error('请检查阈值或月费');
  b.warn = a.warn;
  b.monthly = a.monthly;
  if (['auto', 'light', 'dark'].includes(a.theme)) b.theme = a.theme;
  for (let [k, v] of Object.entries(a.goals || {})) {
    if (!validModel(k) || !validNum(v) || v < 1 || v > 100000000) throw Error('目标应为 1 至 1 亿的整数');
    b.goals[k] = v;
  }
  for (let [k, v] of Object.entries(a.prices || {})) {
    if (
      !validModel(k) ||
      !Array.isArray(v) ||
      v.length !== 4 ||
      !v.every((x) => Number.isFinite(x) && x >= 0 && x <= 1e6)
    )
      throw Error('请检查单价');
    b.prices[k] = v;
  }
  return b;
}
const defaults = settings({ warn: 15, monthly: null });
async function serve(test = false, project = null) {
  await d.scan();
  let token = key(),
    origin,
    last = Date.now(),
    acc = null,
    promise,
    device = d.read(file('device'), null);
  if (!validID(device)) {
    device = d.hash(key());
    d.save(file('device'), device);
  }
  const duo = require('./hub.cjs').hub(() => ({ local: d.state(), acc }), project);
  const server = http.createServer(async (req, res) => {
    const reply = (v, status = 200, type = 'application/json') => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(v) : v);
    };
    try {
      if ('http://' + req.headers.host !== origin) return reply({}, 403);
      if (req.method === 'GET' && ['/orbit.js', '/duo.js', '/duo.css'].includes(req.url))
        return reply(
          fs.readFileSync(path.join(__dirname, req.url.slice(1))),
          200,
          req.url.endsWith('css') ? 'text/css' : 'text/javascript',
        );
      if (req.method === 'GET' && ['/', '/ui.js', '/style.css'].includes(req.url)) {
        const [name, type] =
          req.url === '/'
            ? ['panel.html', 'text/html']
            : req.url === '/ui.js'
              ? ['ui.js', 'text/javascript']
              : ['style.css', 'text/css'];
        return reply(fs.readFileSync(path.join(__dirname, name)), 200, type);
      }
      if (req.method !== 'POST' || req.headers['x-token-board'] !== token || req.headers.origin !== origin)
        return reply({}, 403);
      let buf = [],
        size = 0;
      for await (let part of req) {
        size += part.length;
        if (size > 20e6) return reply({ error: '文件超过 20 MB' }, 413);
        buf.push(part);
      }
      let body = JSON.parse(Buffer.concat(buf).toString() || '{}');
      last = Date.now();
      if (req.url === '/duo') duo.observe();
      const twinResult = await duo.route(req.url, body);
      if (twinResult !== undefined) return reply(twinResult);
      if (req.url === '/refresh') {
        if (!promise) promise = d.cloud().finally(() => (promise = null));
        acc = await promise;
        return reply(acc);
      }
      if (req.url === '/history') {
        void d.history();
        return reply({ ok: true });
      }
      if (req.url === '/data') await d.scan();
      let s = d.state(),
        prefs = file('prefs-' + (s.scope || 'local')),
        db = file('import-' + (s.scope || 'local')),
        imports = d.read(db, []);
      if (req.url === '/save') {
        let b = settings(body);
        d.save(prefs, b);
        return reply(b);
      }
      if (req.url === '/data') return reply({ ...s, device, acc, imports, prefs: d.read(prefs, defaults) });
      if (req.url === '/export') {
        if (!s.scope) throw Error('缺少账号标识，无法安全导出');
        return reply({ format: 1, scope: s.scope, device, rows: s.rows });
      }
      if (req.url === '/import') {
        if (body.device === device) throw Error('文件来自本机');
        let rows = sanitizedRows(body, s.scope),
          combined = new Map(imports.map((x) => [x.id, x]));
        for (let r of rows) if (!combined.has(r.id) || combined.get(r.id).at <= r.at) combined.set(r.id, r);
        d.save(db, [...combined.values()]);
        return reply({ count: combined.size - imports.length });
      }
      if (req.url === '/clear') {
        d.save(db, []);
        return reply({ ok: true });
      }
      return reply({}, 404);
    } catch (e) {
      return reply({ error: e instanceof SyntaxError ? '无法识别文件' : e.message }, 400);
    }
  });
  server.on('close', () => duo.close());
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = 'http://127.0.0.1:' + server.address().port;
  const address = origin + '/#' + token;
  if (test) return { server, address };
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((p) => path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((p) => fs.existsSync(p));
  if (!edge) throw Error('需要 Microsoft Edge');
  const wnd = cp.spawn(edge, ['--app=' + address, '--window-size=1160,860', '--no-first-run'], {
    detached: true,
    stdio: 'ignore',
  });
  wnd.unref();
  if (process.send) process.send('ready', () => process.disconnect());
  setInterval(() => {
    if (!duo.busy() && Date.now() - last > 180000) process.exit(0);
  }, 15000).unref();
}
async function main(mode) {
  if (mode === 'open' || mode === 'open-project') {
    let args = ['serve'];
    if (mode === 'open-project') {
      const raw = process.argv[3];
      if (!raw || !path.isAbsolute(raw)) throw Error('请指定明确的项目目录绝对路径');
      const project = fs.realpathSync(raw);
      if (
        !fs.statSync(project).isDirectory() ||
        project === path.parse(project).root ||
        project === require('node:os').homedir()
      )
        throw Error('请选择具体项目目录');
      args.push(project);
    }
    let child = cp.fork(__filename, args, {
      detached: true,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let timer = setTimeout(() => {
      console.error('面板启动超时');
      process.exit(1);
    }, 30000);
    child.on('message', () => {
      clearTimeout(timer);
      console.log('已启动本地看板服务并请求打开面板');
      child.unref();
      process.exit(0);
    });
    child.on('exit', () => process.exit(1));
    return;
  }
  if (mode === 'serve') return serve(false, process.argv[3] || null);
  const [acc, ag] = await Promise.all([
    mode === 'local' ? null : d.cloud(),
    mode === 'local' ? null : require('./duo.cjs').gemini(),
    d.scan(),
  ]);
  let s = d.state(),
    current = s.choices.find((x) => x.key === s.target),
    last = current?.last;
  let rows = s.rows.filter((x) => x.session === s.target),
    latest = rows.find((x) => x.ms);
  let prefs = d.read(file('prefs-' + (s.scope || 'local')), defaults);
  const snapshot = {
    time: Date.now(),
    bound: s.bound,
    local: current
      ? {
          ...current,
          goal: prefs.goals[current.model] || null,
          remaining: last?.budget ? Math.max(0, last.budget - last.n) : null,
          total: rows.reduce((n, x) => n + x.i + x.o, 0),
          latestCompleted: latest
            ? {
                model: latest.model,
                output: latest.o,
                ms: latest.ms,
                firstTokenMs: latest.tt,
                tokensPerSecond: +((latest.o * 1000) / latest.ms).toFixed(2),
              }
            : null,
        }
      : null,
    account: acc && { ...acc, days: acc.days.slice(0, 7) },
    warnBelow: prefs.warn,
    gemini: ag,
  };
  if (mode === 'inline') {
    const dest = process.argv[3];
    if (!dest || !path.isAbsolute(dest) || path.extname(dest) !== '.html')
      throw Error('需要新 HTML 片段的绝对路径');
    let safe = JSON.stringify(snapshot)
      .replaceAll('<', '\\u003c')
      .replaceAll('>', '\\u003e')
      .replaceAll('&', '\\u0026');
    const template = fs.readFileSync(path.join(__dirname, 'inline.html'), 'utf8');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(
      dest,
      template.replace('__TOKEN_BOARD_JSON__', () => safe),
      { flag: 'wx' },
    );
    console.log(dest);
  } else console.log(JSON.stringify(snapshot));
}
if (require.main === module)
  main(process.argv[2]).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
module.exports = { serve, settings, sanitizedRows };

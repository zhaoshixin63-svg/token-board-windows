'use strict';
const http = require('node:http'),
  fs = require('node:fs'),
  os = require('node:os'),
  crypto = require('node:crypto'),
  path = require('node:path');
const team = require('./duo.cjs');
const read = (name) => fs.readFileSync(path.join(__dirname, name));
const privateIP = (addr) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr);
function interfaces() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((x) => !x.internal && x.family === 'IPv4' && privateIP(x.address))
    .map((x) => x.address);
}
function monitor(snapshot, allowed = interfaces, accept = privateIP) {
  let server, secret, until, url, timer;
  function close() {
    clearTimeout(timer);
    secret = null;
    url = null;
    server?.close();
    server?.closeAllConnections();
    server = null;
  }
  async function open(ip) {
    if (!allowed().includes(ip)) throw Error('请选择本机的私有 IPv4 地址');
    if (server) throw Error('请先关闭现有分享');
    secret = crypto.randomBytes(24).toString('hex');
    server = http.createServer((req, res) => {
      const send = (code, content = '', type = 'text/plain') => {
        res.writeHead(code, {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
          'Content-Type': type + '; charset=utf-8',
        });
        res.end(content);
      };
      if (
        !secret ||
        !accept(req.socket.remoteAddress) ||
        req.method !== 'GET' ||
        req.headers.host !== ip + ':' + server.address().port
      )
        return send(403);
      if (req.url === '/') return send(200, read('screen.html'), 'text/html');
      if (req.url === '/orbit.js' || req.url === '/screen.js')
        return send(200, read(req.url.slice(1)), 'text/javascript');
      if (req.url !== '/status' || req.headers['x-display'] !== secret || Date.now() > until)
        return send(403);
      return send(200, JSON.stringify(snapshot()), 'application/json');
    });
    try {
      await new Promise((resolve, reject) => server.once('error', reject).listen(0, ip, resolve));
    } catch {
      close();
      throw Error('局域网监听失败');
    }
    until = Date.now() + 1800000;
    url = 'http://' + ip + ':' + server.address().port + '/#' + secret;
    timer = setTimeout(close, 1800000);
    timer.unref();
  }
  return { open, close, info: () => (url ? { url, until } : null) };
}
function hub(getData, project = null) {
  const queue = team.schedule();
  let ag = { status: '正在检测', windows: [] },
    agTask,
    history = { ag: [], cx: [] },
    sessions = [],
    seen = 0,
    owner;
  const share = monitor(projection);
  async function sync(force = false) {
    if (!force && Date.now() - seen < 60000) return;
    if (agTask) return agTask;
    seen = Date.now();
    agTask = team
      .gemini()
      .then((x) => (ag = x))
      .finally(() => (agTask = null));
    return agTask;
  }
  function state() {
    const { local, acc } = getData();
    const cx = acc?.pools?.find((p) => p.id === 'codex');
    const now = Date.now();
    const agents = {};
    for (const [a, p] of Object.entries({ ag, cx: cx && { ...cx, at: acc.at } })) {
      let h = history[a];
      if (p?.at && h.at(-1)?.at !== p.at) {
        for (let w of p.windows) if (w.left != null) h.push({ ...w, at: p.at });
        history[a] = h = h.filter((x) => now - x.at < 3600000).slice(-180);
      }
      let active = queue.jobs.some((j) =>
        j.steps.some((step) => step.agent === a && step.state === 'running'),
      );
      agents[a] = {
        ...team.reading(p, h),
        active,
        installed: !!team.binary(a),
        status: a === 'ag' ? ag.status : cx ? '已连接' : '暂无额度数据',
      };
    }
    let current = local.choices.find((x) => x.key === local.target)?.last;
    let recent = local.choices
      .filter((x) => x.last && now - x.last.at < 600000)
      .map((x) => ({ at: x.last.at, key: x.key, model: x.last.model }));
    agents.cx.sessions = recent;
    agents.ag.sessions = sessions;
    return {
      project,
      agents,
      context: current?.budget ? Math.max(0, 100 - (current.n / current.budget) * 100) : null,
      models: team.models,
      jobs: queue.jobs.slice().reverse(),
      interfaces: interfaces(),
      share: share.info(),
    };
  }
  function projection() {
    observe();
    const { agents, context, jobs } = state();
    const result = { context, count: jobs.filter((x) => !x.end).length };
    for (const a of ['ag', 'cx'])
      result[a] = { left: agents[a].left, active: agents[a].active, count: agents[a].sessions.length };
    return result;
  }
  function route(url, body) {
    switch (url) {
      case '/duo': {
        const info = state();
        return { ...info, recommend: team.route(info.agents, Number.isInteger(body.warn) ? body.warn : 15) };
      }
      case '/sync-ag':
        return sync(true).then(() => ({ ok: true }));
      case '/enqueue': {
        const info = state();
        if (body.plan === 'auto')
          body.plan = team.route(info.agents, Number.isInteger(body.warn) ? body.warn : 15).key;
        const plan = team.plans[body.plan];
        if (!Array.isArray(plan) || body.submit !== true) throw Error('请确认投递任务');
        for (let a of plan) {
          if (!info.agents[a].installed)
            throw Error('缺少 ' + (a === 'cx' ? 'Codex' : 'Antigravity') + ' CLI');
          if (info.agents[a].left === 0) throw Error('本次调度存在已耗尽的额度池');
        }
        return queue.add(body);
      }
      case '/deliver': {
        const job = queue.jobs.find((j) => j.id === body.id);
        if (
          !project ||
          body.project !== project ||
          body.save !== true ||
          job?.state !== 'done' ||
          job.steps.at(-1).truncated
        )
          throw Error('不能保存该结果');
        return deliver(project, job.id, job.steps.at(-1).answer);
      }
      case '/cancel':
        queue.cancel(body.id);
        return {};
      case '/clear-jobs':
        queue.clear();
        return {};
      case '/share':
        return share.open(body.ip).then(() => share.info());
      case '/unshare':
        share.close();
        return {};
    }
  }
  let agUpdated = 0;
  function observe() {
    if (Date.now() - agUpdated > 8000) {
      sessions = team.agSessions();
      agUpdated = Date.now();
    }
    void sync();
  }
  return {
    route,
    observe,
    busy: () => queue.busy() || !!share.info(),
    close() {
      share.close();
      for (const j of queue.jobs) if (!j.end) queue.cancel(j.id);
    },
  };
}
function deliver(project, id, answer) {
  if (!/^[0-9a-f-]{36}$/.test(id) || !path.isAbsolute(project) || fs.realpathSync(project) !== project)
    throw Error('项目目录或任务无效');
  const file = 'TokenBoard-' + id + '.md';
  const dest = path.join(project, file);
  try {
    fs.writeFileSync(dest, answer, { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    throw Error(e.code === 'EEXIST' ? '文件已存在，不覆盖' : '写入失败，请检查项目目录');
  }
  if (fs.readFileSync(dest, 'utf8') !== answer) throw Error('回读校验未通过');
  return { file, sha256: crypto.createHash('sha256').update(answer).digest('hex') };
}
module.exports = { hub, monitor, interfaces, deliver };

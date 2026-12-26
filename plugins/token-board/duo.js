'use strict';
const twin = (() => {
  let state,
    scene,
    mini,
    polling = false,
    chosenAgent = '',
    selectedJob = '',
    lastStamp = '',
    lastPanel = '',
    sending = false;
  const names = { ag: 'Antigravity', cx: 'ChatGPT' };
  const modes = {
    auto: '按余量分工 · 自动选择一端或双端',
    duo: 'Gemini 规划 → Codex 执行',
    audit: 'Gemini 规划 → Codex 执行 → Gemini 复核',
    reverse: 'Codex 规划 → Gemini 执行',
    ag: '仅 Gemini',
    cx: '仅 Codex',
  };
  const phases = {
    running: '进行中',
    queued: '排队中',
    done: '已返回',
    failed: '失败',
    cancelled: '已取消',
    skipped: '未执行',
  };
  const remain = (t) => {
    let n = Math.max(0, Math.ceil((t - Date.now()) / 60000));
    return n >= 1440
      ? Math.floor(n / 1440) + ' 天 ' + Math.floor((n % 1440) / 60) + ' 小时'
      : n >= 60
        ? Math.floor(n / 60) + ' 时 ' + (n % 60) + ' 分'
        : n + ' 分';
  };
  function cap(title, n, color, x, y) {
    return (
      '<div class="card cap"><div class="halo" style="--hue:' +
      color +
      ';--level:' +
      Math.max(0, Math.min(100, n || 0)) +
      '%"><b>' +
      (n == null ? '—' : fmt(Math.round(n * 10) / 10) + '%') +
      '</b></div><div class="tight"><h3>' +
      title +
      '</h3><small>' +
      x +
      '</small><small>' +
      y +
      '</small></div></div>'
    );
  }
  function trend(a) {
    const t = a.trend,
      w = a.windows[0];
    return (
      (w ? (w.minutes === 300 ? '5 小时' : w.minutes === 10080 ? '每周' : w.minutes + ' 分钟') : '无窗口') +
      ' · ' +
      (t ? fmt(t.rate) + ' 百分点/时' : '速率待采样')
    );
  }
  function miniView() {
    if (!state || !mini || mini.closed) return;
    const doc = mini.document;
    doc.body.style.cssText = 'background:#0a1929;color:#e3f3ff;font:14px system-ui;margin:18px';
    const { agents, jobs } = state;
    doc.body.innerHTML =
      '<strong>双星速览 · Token Board</strong><div style="margin:12px 0">' +
      ['ag', 'cx']
        .map(
          (k) =>
            '<div style="padding:10px 0">' +
            names[k] +
            '　' +
            pct(agents[k].left) +
            '　' +
            (agents[k].active ? '执行中' : '无运行任务') +
            '<div style="height:6px;background:#243952;margin-top:8px"><div style="background:' +
            (k === 'ag' ? '#9c90ff' : '#5adebe') +
            ';height:100%;width:' +
            (agents[k].left || 0) +
            '%"></div></div></div>',
        )
        .join('') +
      '</div>当前上下文剩余 ' +
      pct(state.context) +
      '<br>未完成 ' +
      jobs.filter((j) => !j.end).length +
      ' 项　' +
      new Date().toLocaleTimeString();
  }
  function template() {
    return (
      '<div class="caps" id="caps"></div><div class="cluster">' +
      '<section class="card sky" id="sky"><canvas aria-label="双智能体轨道图，可拖动旋转"></canvas><div class="controls"><h3>双星协作</h3><span class="spacer"></span><button data-duo="pause">暂停</button><button data-duo="full">全屏</button><button data-duo="mini">小窗</button></div><div class="caption"><i class="dot" id="flowdot"></i><span id="flowLabel">等待任务</span><span class="spacer"></span>拖动旋转 · 点选星球</div></section>' +
      '<section class="card"><div class="line"><h3>新建任务</h3><span class="spacer"></span><button class="tiny" data-duo="recommend">采用建议</button></div><div class="notice" id="advice"></div><select aria-label="任务分工" id="plan">' +
      Object.entries(modes)
        .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
        .join('') +
      '</select>' +
      '<div class="modes"><select id="agmodel" aria-label="Gemini 模型"></select><select id="cxmodel" aria-label="GPT 模型"></select></div>' +
      '<textarea id="brief" maxlength="6000" placeholder="输入任务，例如：为科研论文整理一份图表审查清单。只发送你在这里填写的内容和本次交接结果。"></textarea><input id="expect" maxlength="160" class="wide" placeholder="可选验收条件 · 最终回复应包含的文字" style="margin-bottom:10px"><div id="bind"></div><div class="line"><small>使用对应账号额度</small><span class="spacer"></span><button class="primary" data-duo="send">确认派单</button></div></section></div>' +
      '<section class="card"><div class="line"><h3>任务与交接记录</h3><span class="sub" id="jobcount"></span><span class="spacer"></span><button data-duo="clear" class="tiny">清除已结束</button></div><div id="jobs"></div><small>完成只表示收到回复。可填写预期片段核对结果。任务文本仅在本次面板服务中保留，各平台可能保存调用记录。</small></section>' +
      '<section class="card"><div class="line"><h3>额度与近期会话</h3><span class="spacer"></span><button class="tiny" data-duo="sync">同步 Gemini</button></div><div id="sessions"></div><p class="sub">星球的卫星表示近 10 分钟更新的会话，每端最多绘制 10 颗。Antigravity 仅读取会话文件修改时间，无法据此确认具体模型或运行状态。光流仅表示本面板派单。</p><p class="sub">速率按同一重置窗口最近一小时的变化估算。至少需要 5 分钟和一次余量下降，切换账号后请重开面板。</p></section>' +
      '<section class="card"><details class="collapse"><summary>局域网只读监控 · 默认关闭</summary><p class="notice">仅在可信的私人 Wi-Fi 使用。HTTP 链接 30 分钟内有效，持有者可见余量、会话数和忙闲状态。不会提供任务正文、结果或控制接口。不要公开分享链接。</p><div id="share"></div></details></section>'
    );
  }
  function renderJob(j) {
    let done = j.steps.filter((x) => x.state === 'done').length;
    return (
      '<div class="divider"></div><div class="line"><span class="jobtitle">' +
      esc(j.prompt.slice(0, 90)) +
      '</span><span class="spacer"></span><span class="badge ' +
      (j.error ? 'bad' : '') +
      '">' +
      phases[j.state] +
      ' ' +
      done +
      '/' +
      j.steps.length +
      '</span>' +
      (j.end ? '' : '<button class="tiny" data-duo="cancel" data-id="' + j.id + '">取消</button>') +
      '</div>' +
      '<small>' +
      time(j.at) +
      ' · 文本模式' +
      ' · ' +
      j.steps.map((x) => names[x.agent]).join(' → ') +
      '</small>' +
      bar((100 * done) / j.steps.length) +
      j.steps
        .map(
          (x, i) =>
            '<div class="flow-step ' +
            x.state +
            '"><div class="line"><b>' +
            x.role +
            '</b>' +
            esc(x.model) +
            '<small>' +
            phases[x.state] +
            (x.end ? ' · ' + sec(x.end - x.at) : '') +
            (x.tokens != null ? ' · ' + fmt(x.tokens) + ' Token' : '') +
            '</small></div>' +
            (x.answer
              ? '<details><summary>查看回复' +
                (x.truncated ? '（已截断）' : '') +
                '</summary><div class="answer">' +
                esc(x.answer) +
                '</div><button class="tiny" data-duo="copy" data-id="' +
                j.id +
                '" data-index="' +
                i +
                '">复制回复</button></details>'
              : '') +
            '</div>',
        )
        .join('') +
      (j.error ? '<p class="bad">' + esc(j.error) + '</p>' : '') +
      (state.project && j.state === 'done' && !j.steps.at(-1).truncated
        ? '<button class="tiny" data-duo="deliver" data-id="' +
          j.id +
          '">另存最终回复到项目</button><small class="url"></small>'
        : '') +
      (j.expected && j.state === 'done'
        ? '<div class="' +
          (j.check ? 'accent' : 'bad') +
          '">自动核对 · ' +
          (j.check ? '匹配通过' : '未匹配，请复核') +
          ' · ' +
          esc(j.expected) +
          '</div>'
        : '') +
      (j.state === 'done'
        ? '<div class="line row"><input style="width:220px" aria-label="验收关键词" placeholder="最终回复应包含的文字"><button data-duo="verify" data-id="' +
          j.id +
          '" class="tiny">核对结果</button><small></small></div>'
        : '')
    );
  }
  function render() {
    miniView();
    if (tab !== 'duo' || !state || !$('caps')) return;
    const { agents, jobs, models, share, interfaces, recommend } = state;
    for (let a of ['ag', 'cx']) {
      let sel = $(a + 'model');
      if (!sel.options.length)
        sel.innerHTML = models[a].map((m) => '<option>' + esc(m) + '</option>').join('');
    }
    if (!$('bind').textContent) {
      if (state.project)
        $('bind').innerHTML = '<small class="url">可另存结果至 ' + esc(state.project) + '</small>';
      else $('bind').innerHTML = '<small>文本模式 · 可在项目模式另存结果</small>';
    }
    const a = agents.ag,
      b = agents.cx,
      x = active().last;
    const c = x?.budget ? Math.max(0, 100 - (x.n / x.budget) * 100) : null;
    const desc = (v) =>
      v.left != null && v.left <= pref.warn
        ? '<span class="bad">低额度提醒</span>'
        : v.trend
          ? v.trend.before
            ? '约 ' + remain(v.trend.until) + ' 后耗尽'
            : '预计可用至重置'
          : v.windows[0]?.reset
            ? '重置于 ' + remain(v.windows[0].reset * 1000) + ' 后'
            : esc(v.status);
    $('caps').innerHTML =
      cap('Gemini 余量', a.left, '#8674e4', trend(a), desc(a)) +
      cap('Codex 余量', b.left, '#12ac91', trend(b), desc(b)) +
      cap(
        '上下文剩余',
        c,
        '#478bd3',
        esc(x?.model || '当前会话'),
        x?.budget ? fmt(Math.max(0, x.budget - x.n)) + ' Token' : '等待请求',
      );
    scene?.update({
      ag: { ...a, count: a.sessions.length },
      cx: { ...b, count: b.sessions.length },
      link: jobs.some((j) => j.state === 'running' && j.steps.length > 1),
    });
    $('advice').textContent = recommend.reason;
    $('flowdot').className = 'dot ' + (a.active || b.active ? 'hot' : '');
    let run = jobs.find((x) => x.state === 'running'),
      step = run?.steps.find((x) => x.state === 'running');
    $('flowLabel').textContent = step
      ? names[step.agent] + ' · ' + step.role + ' ' + sec(Date.now() - step.at)
      : '等待任务';
    const stamp = JSON.stringify(jobs.map((x) => [x.id, x.state, x.steps.map((y) => y.state)]));
    if (stamp !== lastStamp) {
      lastStamp = stamp;

      $('jobcount').textContent = jobs.filter((x) => !x.end).length + ' 项未完成';
      $('jobs').innerHTML =
        jobs.map(renderJob).join('') ||
        '<div class="empty">还没有派单。选择分工，填写任务并确认后，交接过程会显示在这里。</div>';
    }
    $('sessions').innerHTML =
      '<div class="two">' +
      ['ag', 'cx']
        .map((k) => {
          const v = agents[k];
          return (
            '<div><div class="agentLine"><b>' +
            names[k] +
            '</b><small>' +
            esc(v.status) +
            ' · ' +
            time(v.at) +
            '</small></div>' +
            [300, 10080]
              .map((m) => {
                const w = v.windows.find((x) => x.minutes === m);
                return (
                  '<div class="agentLine">' +
                  (m === 300 ? '5 小时' : '每周') +
                  '<b>' +
                  pct(w?.left) +
                  '</b><small>' +
                  (w?.reset ? time(w.reset * 1000) + ' 重置' : '未提供重置时间') +
                  '</small></div>'
                );
              })
              .join('') +
            '<div class="agentLine"><button data-duo="focus" data-agent="' +
            k +
            '" class="tiny">' +
            (chosenAgent === k ? '收起' : '查看') +
            ' ' +
            v.sessions.length +
            ' 个近期会话</button></div>' +
            (chosenAgent === k
              ? v.sessions
                  .map(
                    (z) =>
                      '<div class="agentLine"><small>' +
                      z.key.slice(0, 7) +
                      ' · ' +
                      time(z.at) +
                      ' ' +
                      esc(z.model) +
                      '</small>' +
                      (k === 'cx'
                        ? '<button class="tiny" data-duo="thread" data-id="' + z.key + '">详情</button>'
                        : '') +
                      '</div>',
                  )
                  .join('')
              : '') +
            '</div>'
          );
        })
        .join('') +
      '</div>';
    const marker = JSON.stringify([interfaces, share]);
    if (marker !== lastPanel) {
      lastPanel = marker;
      $('share').innerHTML = share
        ? '<div class="url">' +
          esc(share.url) +
          '</div><div class="line"><small>' +
          time(share.until) +
          ' 到期</small><button data-duo="stop">关闭分享</button></div>'
        : interfaces.length
          ? '<div class="line"><select aria-label="本机地址" id="ip" style="width:auto">' +
            interfaces.map((ip) => '<option>' + esc(ip) + '</option>').join('') +
            '</select><button data-duo="lan">开启 30 分钟</button></div>'
          : '未检测到可用的私有 IPv4 地址';
    }
  }
  async function poll() {
    if (!s || polling || (tab !== 'duo' && (!mini || mini.closed))) return;
    polling = true;
    try {
      state = await api('duo', { warn: pref.warn });
      render();
    } finally {
      polling = false;
    }
  }
  function mount() {
    if (!$('caps')) {
      $('duo').innerHTML = template();
      lastStamp = '';
      lastPanel = '';
      scene = orbit($('sky').querySelector('canvas'), (agent) => {
        chosenAgent = agent;
        render();
        $('sessions').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      document.querySelector('[data-duo=pause]').textContent = scene.paused ? '播放' : '暂停';
      $('plan').onchange = () => {
        const v = $('plan').value;
        $('agmodel').disabled = v === 'cx';
        $('cxmodel').disabled = v === 'ag';
      };
    }
    render();
    safe(poll)();
  }
  async function action(b) {
    const { duo: k, id, agent, index } = b.dataset;
    if (k === 'pause') {
      b.textContent = scene.toggle() ? '播放' : '暂停';
      return;
    }
    if (k === 'full')
      return document.fullscreenElement ? document.exitFullscreen() : $('sky').requestFullscreen();
    if (k === 'mini') {
      mini = window.open('', 'tb' + key.slice(0, 12), 'popup,width=370,height=315');
      if (!mini) throw Error('请允许本地弹窗');
      mini.document.title = '双星速览';
      miniView();
      return;
    }
    if (!state) return;
    const j = state.jobs.find((x) => x.id === id);
    if (k === 'copy') {
      await navigator.clipboard.writeText(j.steps[Number(index)].answer);
      notify('已复制');
      return;
    }
    if (k === 'deliver') {
      if (
        !confirm(
          '将最终回复保存为新的 Markdown 文件：\n' +
            state.project +
            '/TokenBoard-' +
            id +
            '.md\n\n预览：' +
            j.steps.at(-1).answer.slice(0, 260),
        )
      )
        return;
      const saved = await api('deliver', { id, project: state.project, save: true });
      b.nextElementSibling.textContent =
        ' 已保存并校验 ' + saved.file + ' · SHA-256 ' + saved.sha256.slice(0, 12);
      b.disabled = true;
      return;
    }
    if (k === 'verify') {
      const v = b.previousElementSibling.value.trim();
      b.nextElementSibling.textContent = !v
        ? '请先填写预期内容'
        : j.steps.at(-1).answer.includes(v)
          ? '匹配通过'
          : '未匹配';
      return;
    }
    if (k === 'recommend') {
      if (!state.recommend.key) throw Error(state.recommend.reason);
      $('plan').value = state.recommend.key;
      $('plan').onchange();
      return;
    }
    if (k === 'send') {
      const prompt = $('brief').value.trim(),
        plan = $('plan').value;
      if (sending || !prompt) throw Error('请填写任务');
      if (
        !confirm(
          modes[plan] +
            (plan === 'auto' ? '（允许 Gemini 与 Codex 按余量参与）' : '') +
            '\n将向上述服务发送任务及上游回复，消耗相应额度。请勿输入密钥或私人资料。继续吗？',
        )
      )
        return;
      sending = true;
      b.disabled = true;
      try {
        await api('enqueue', {
          plan,
          prompt,
          expected: $('expect').value,
          warn: pref.warn,
          ag: $('agmodel').value,
          cx: $('cxmodel').value,
          submit: true,
        });
        $('brief').value = '';
        $('expect').value = '';
        notify('已加入队列');
      } finally {
        sending = false;
        b.disabled = false;
      }
    }
    if (k === 'focus') chosenAgent = chosenAgent === agent ? '' : agent;
    if (k === 'thread') {
      session = id;
      tab = 'overview';
      draw();
      return;
    }
    if (k === 'cancel') await api('cancel', { id });
    if (k === 'clear' && confirm('清除本窗口已结束的任务和结果？')) await api('clear-jobs');
    if (k === 'sync') {
      b.disabled = true;
      try {
        await api('sync-ag');
      } finally {
        b.disabled = false;
      }
    }
    if (k === 'lan') await api('share', { ip: $('ip').value });
    if (k === 'stop') await api('unshare');
    await poll();
  }
  setInterval(safe(poll), 2200);
  return { mount, action };
})();

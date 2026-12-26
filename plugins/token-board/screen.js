const secret = location.hash.slice(1);
history.replaceState(null, '', '/');
const view = orbit(document.querySelector('canvas'));
async function update() {
  const status = document.getElementById('status');
  try {
    const r = await fetch('/status', { headers: { 'x-display': secret }, signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw Error();
    const data = await r.json();
    view.update(data);
    status.textContent = '活动任务 ' + data.count + ' · ' + new Date().toLocaleTimeString();
    document.querySelector('section').innerHTML = [
      ['Gemini 余量', data.ag.left],
      ['Codex 余量', data.cx.left],
      ['上下文剩余', data.context],
    ]
      .map(
        ([title, p]) =>
          '<article>' + title + '<b>' + (p == null ? '未知' : p.toFixed(1) + '%') + '</b></article>',
      )
      .join('');
  } catch {
    view.update({});
    document.querySelector('section').replaceChildren();
    status.textContent = '只读链接已关闭或网络不可用';
  }
}
update();
setInterval(update, 8000);

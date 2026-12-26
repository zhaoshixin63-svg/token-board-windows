'use strict';
// Perspective projection of a two-body orbit. The stage runs without web fonts or CDNs.
function orbit(canvas, select) {
  const ctx = canvas.getContext('2d'),
    tau = 2 * Math.PI;
  let yaw = 0,
    tilt = 0.35,
    drag = null,
    t = 0,
    pause = matchMedia('(prefers-reduced-motion: reduce)').matches,
    last = 0,
    spots = [],
    state = {},
    stopped = false;
  const rnd = (n) => Math.abs(Math.sin(n * 73.231) * 13827) % 1;
  const colors = ['#a096ff', '#49e6ca'];
  function point(x, y, z, W, H) {
    let a = x * Math.cos(yaw) - z * Math.sin(yaw),
      b = x * Math.sin(yaw) + z * Math.cos(yaw);
    const depth = b * Math.cos(tilt) - y * Math.sin(tilt),
      scale = 950 / (950 - depth);
    return [W / 2 + a * scale, H / 2 + (b * Math.sin(tilt) + y * Math.cos(tilt)) * scale, scale, depth];
  }
  function disk(x, y, r, style) {
    ctx.fillStyle = style;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, tau);
    ctx.fill();
  }
  function halo(x, y, r, c) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c);
    g.addColorStop(1, 'transparent');
    disk(x, y, r, g);
  }
  function label(x, y, text, font, c) {
    ctx.font = font;
    ctx.fillStyle = c;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y);
  }
  function frame(now) {
    if (stopped || !canvas.isConnected) return;
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 32 || !canvas.clientWidth) return;
    if (!pause && !drag) t += Math.min(0.08, (now - last) / 1000);
    last = now;
    const W = canvas.clientWidth,
      H = canvas.clientHeight,
      k = Math.min(2, devicePixelRatio || 1);
    if (canvas.width !== Math.floor(W * k) || canvas.height !== Math.floor(H * k)) {
      canvas.width = Math.floor(W * k);
      canvas.height = Math.floor(H * k);
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#091529';
    ctx.fillRect(0, 0, W, H);
    const R = Math.min(W * 0.223, H * 0.54),
      r = Math.min(43, W * 0.073, H * 0.142);
    for (let i = 1; i < 185; i++)
      disk(
        rnd(i) * W,
        rnd(i + 200) * H,
        rnd(i + 400) * 1.18,
        'rgba(193,224,255,' + (0.18 + 0.29 * rnd(i + 900)) + ')',
      );
    for (let n of [0.52, 1, 1.45]) {
      ctx.strokeStyle = n === 1 ? '#486187' : '#1e3352';
      ctx.lineWidth = 1;
      ctx.setLineDash(n === 1 ? [] : [2, 5]);
      ctx.beginPath();
      for (let i = 0; i <= 140; i++) {
        let u = (tau * i) / 140;
        let [x, y] = point(n * R * Math.cos(u), 0, n * R * Math.sin(u), W, H);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const phi = 0.28 + 0.48 * Math.sin(t * 0.18);
    const bodies = ['ag', 'cx'].map((a, i) => {
      const angle = phi + (i ? 0 : Math.PI),
        [x, y, s, z] = point(R * Math.cos(angle), 0, R * Math.sin(angle), W, H);
      return { a, i, x, y, s, z, r: r * s, c: colors[i], ...state[a] };
    });
    const [p, q] = bodies;
    if (p.active || q.active || state.link) {
      const grad = ctx.createLinearGradient(p.x, p.y, q.x, q.y);
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(1, colors[1]);
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        let f = (t * 0.34 + i * 0.2) % 1;
        if (p.active) f = 1 - f;
        let x = p.x * (1 - f) + q.x * f,
          y = p.y * (1 - f) + q.y * f;
        halo(x, y, 10, '#b0e8ff');
        disk(x, y, 2, 'white');
      }
    }
    spots = [];
    for (const b of bodies.sort((a, b) => a.z - b.z)) {
      let { x, y, r: r0, c, i, a, active, count } = b;
      halo(x, y, r0 * (active ? 3.4 : 2.5), c + '73');
      let g = ctx.createRadialGradient(x - r0 * 0.34, y - r0 * 0.4, r0 * 0.04, x, y, r0);
      g.addColorStop(0, '#f0fffd');
      g.addColorStop(0.25, c);
      g.addColorStop(0.78, i ? '#0c736c' : '#4e43a4');
      g.addColorStop(0.97, i ? '#07394a' : '#211e58');
      g.addColorStop(1, c);
      disk(x, y, r0, g);
      ctx.strokeStyle = c + '99';
      ctx.beginPath();
      ctx.ellipse(x, y, r0 * 1.42, r0 * 0.27, -0.32, 0, Math.PI);
      ctx.stroke();
      if (active) {
        ctx.strokeStyle = c;
        ctx.beginPath();
        ctx.arc(x, y, r0 * (1.24 + 0.1 * Math.sin(t * 3)), 0, tau);
        ctx.stroke();
      }
      for (let j = 0; j < Math.min(10, count || 0); j++) {
        let w = t * 0.6 + j * 2.4,
          X = x + r0 * 1.58 * Math.cos(w),
          Y = y + r0 * 0.68 * Math.sin(w) - r0 * 0.4 * Math.cos(w);
        halo(X, Y, 7, c);
        disk(X, Y, 2.8, '#deffff');
      }
      const pos = Math.max(55, Math.min(W - 55, x)),
        yy = Math.min(H - 28, y + r0 + 26);
      label(pos, yy, i ? 'ChatGPT' : 'Antigravity', '600 14px Segoe UI', '#fcffff');
      label(
        pos,
        yy + 18,
        active ? '执行中' : '近 10 分钟 ' + (count || 0) + ' 个会话',
        '12px Microsoft YaHei',
        '#acc4db',
      );
      spots.push({ x, y, a, r: r0 * 1.5 });
    }
  }
  canvas.onpointerdown = (e) => {
    drag = [e.clientX, e.clientY, yaw, tilt];
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    yaw = Math.max(-0.95, Math.min(0.78, drag[2] + (e.clientX - drag[0]) * 0.006));
    tilt = Math.max(-0.72, Math.min(0.72, drag[3] + (e.clientY - drag[1]) * 0.005));
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.clientX - drag[0], e.clientY - drag[1]) < 5)
      for (const p of spots) if (Math.hypot(e.offsetX - p.x, e.offsetY - p.y) < p.r) select?.(p.a);
    drag = null;
  };
  canvas.onpointercancel = () => (drag = null);
  requestAnimationFrame(frame);
  return {
    update(v) {
      state = v;
    },
    toggle() {
      return (pause = !pause);
    },
    get paused() {
      return pause;
    },
    stop() {
      stopped = true;
    },
  };
}

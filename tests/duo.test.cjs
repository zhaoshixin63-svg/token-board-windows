'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const t = require('../plugins/token-board/duo.cjs');
const hub = require('../plugins/token-board/hub.cjs');
const finish = async (q) => {
  for (let i = 0; i < 100 && q.busy(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(q.busy(), false);
};
test('Only Gemini quota, skip other pools and protect missing values', () => {
  const r = t.agPools({
    status: 'SUCCESS',
    command: {
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-5h', remaining_fraction: 0 },
              { id: 'gemini-weekly', remaining_fraction: 0.47 },
            ],
          },
          { name: 'Other', buckets: [{ id: '3p-weekly', remaining_fraction: 0.01 }] },
        ],
      },
    },
  });
  assert.deepEqual(
    r.map((x) => x.left),
    [0, 47],
  );
  assert.equal(t.remaining({ windows: r }), 0);
  assert.equal(t.remaining({ windows: [] }), null);
  assert.equal(t.remaining({ windows: [{ reset: 1, left: 0 }] }), null);
});
test('Burn rate needs a 5 minute sample in the same reset window', () => {
  const now = Date.now(),
    w = { minutes: 300, reset: Math.floor(now / 1000) + 3600, left: 5 };
  const values = [
    { ...w, at: now - 600000, left: 15 },
    { ...w, at: now },
  ];
  assert.equal(t.forecast(values, w, now).rate, 60);
  assert.equal(t.forecast(values, w, now).before, true);
  assert.equal(t.forecast(values, { ...w, reset: 44 }, now), null);
  assert.equal(t.forecast(values.slice(1), w, now), null);
});
test('Quota routing and missing CLI fallback', () => {
  const agent = (left) => ({ left, installed: true });
  assert.equal(t.route({ ag: agent(0), cx: agent(50) }).key, 'cx');
  assert.equal(t.route({ ag: agent(42), cx: agent(25) }).key, 'duo');
  assert.equal(t.route({ ag: agent(42), cx: agent(5) }).key, 'ag');
  assert.equal(t.route({ ag: agent(0), cx: { installed: false } }).key, null);
});
test('Queue, actual handoff, third-stage review and expected-string checks', async () => {
  const calls = [];
  const q = t.schedule(async (a, m, p) => {
    calls.push([a, p]);
    return { answer: 'result ' + calls.length };
  });
  q.add({ plan: 'audit', prompt: 'test', expected: 'result 3' });
  q.add({ plan: 'reverse', prompt: 'test', expected: 'nothing' });
  await finish(q);
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['ag', 'cx', 'ag', 'cx', 'ag'],
  );
  assert.ok(calls[1][1].includes('result 1') && calls[2][1].includes('result 2'));
  assert.deepEqual(
    q.jobs.map((x) => x.check),
    [true, false],
  );
  assert.throws(() => q.add({ plan: 'duo', ag: 'other', prompt: 'x' }));
  assert.throws(() => q.add({ plan: 'unknown', prompt: 'x' }));
});
test('Cancel running and queued tasks without issuing new steps', async () => {
  const q = t.schedule(
    async (a, m, p, s) =>
      new Promise((resolve, reject) => s.addEventListener('abort', () => reject(Error('stop')))),
  );
  const first = q.add({ plan: 'duo', prompt: '1' }),
    second = q.add({ plan: 'cx', prompt: '2' });
  q.cancel(second.id);
  q.cancel(first.id);
  await finish(q);
  assert.deepEqual(
    q.jobs.map((x) => x.state),
    ['cancelled', 'cancelled'],
  );
  assert.equal(q.jobs[0].steps[1].state, 'skipped');
});
test('Failed steps stop handoff', async () => {
  let count = 0;
  const q = t.schedule(async () => {
    count++;
    throw Error('test');
  });
  q.add({ plan: 'duo', prompt: 'text' });
  await finish(q);
  assert.equal(count, 1);
  assert.equal(q.jobs[0].state, 'failed');
});
test('Read-only screen blocks unauthenticated reads and all writes on loopback test fixture', async () => {
  const m = hub.monitor(
    () => ({ count: 1 }),
    () => ['127.0.0.1'],
    (a) => a === '127.0.0.1',
  );
  try {
    await m.open('127.0.0.1');
    const u = new URL(m.info().url),
      headers = { 'x-display': u.hash.slice(1) };
    assert.equal((await fetch(u.origin + '/status')).status, 403);
    assert.equal((await fetch(u.origin + '/enqueue', { headers, method: 'POST' })).status, 403);
    assert.deepEqual(await (await fetch(u.origin + '/status', { headers })).json(), { count: 1 });
  } finally {
    m.close();
  }
});

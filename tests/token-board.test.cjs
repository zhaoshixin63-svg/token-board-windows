'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const plugin = '../plugins/token-board';
const data = require(plugin + '/data.cjs');
const board = require(plugin + '/board.cjs');

test('marketplace points to a complete local plugin', () => {
  const entry = require('../.agents/plugins/marketplace.json').plugins[0];
  const root = path.resolve(__dirname, '..', entry.source.path);
  const manifest = require(path.join(root, '.codex-plugin/plugin.json'));
  assert.equal(entry.name, manifest.name);
  for (const f of [
    'skills/token-board/SKILL.md',
    'board.cjs',
    'data.cjs',
    'ui.js',
    'panel.html',
    'inline.html',
    'style.css',
  ]) {
    assert.ok(fs.statSync(path.join(root, f)).isFile(), f);
  }
});

test('5-hour and weekly windows preserve zero remaining', () => {
  const p = data.limits({
    limit_id: 'shared',
    primary: { used_percent: 100, window_minutes: 300 },
    secondary: { used_percent: 25, window_minutes: 10080 },
  });
  assert.deepEqual(
    p.windows.map((w) => [w.minutes, w.left]),
    [
      [300, 0],
      [10080, 75],
    ],
  );
});

test('missing quota stays unknown and API values are bounded', () => {
  const p = data.limits({ primary: { windowDurationMins: 300 }, secondary: { usedPercent: 105 } });
  assert.deepEqual(
    p.windows.map((w) => w.left),
    [null, 0],
  );
});

test('model goals are independent and invalid settings are rejected', () => {
  const prefs = { warn: 15, monthly: null, goals: { alpha: 64000, beta: 128000 } };
  assert.deepEqual(board.settings(prefs).goals, prefs.goals);
  assert.throws(() => board.settings({ ...prefs, warn: 101 }));
  assert.throws(() => board.settings({ ...prefs, goals: { alpha: -1 } }));
});

test('import rejects records from another account', () => {
  const file = { format: 1, device: 'a'.repeat(24), scope: 'demo', rows: [] };
  assert.deepEqual(board.sanitizedRows(file, 'demo'), []);
  assert.throws(() => board.sanitizedRows(file, 'different'));
});

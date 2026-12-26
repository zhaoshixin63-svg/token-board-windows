const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { deliver } = require('../plugins/token-board/hub.cjs');
test('Explicit delivery is confined to a new Markdown file, read back and never overwritten', () => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tb-test-')));
  const id = crypto.randomUUID();
  const result = deliver(folder, id, '测试 OK');
  assert.throws(() => deliver(folder, id, 'new'));
  assert.throws(() => deliver(folder, '../other', 'new'));
  assert.equal(fs.readFileSync(path.join(folder, result.file), 'utf8'), '测试 OK');
  fs.unlinkSync(path.join(folder, result.file));
  fs.rmdirSync(folder);
});

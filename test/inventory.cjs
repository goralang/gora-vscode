const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const samples = require('./samples.cjs');
const { testFile } = require('../out/testProcess');
const { coverageLines } = require('../out/reports');

exports.sample = (exe, root) => samples.sample(exe, root, 'inventory');
exports.calls = [
  ['int', 'quantity'], ['float', 'kg'], ['string', 'label'], ['bool', 'active']
].map(([kind, key]) => [
  `json.get_${kind}_or(row, "${key}",`,
  `std/json.get_${kind}_or(object, key, fallback): result[${kind}, string]`, 2
]);

function item(row, sku, overrides) {
  return { row, sku, label: sku, quantity: 1, kg: 0, active: true, ...overrides };
}

async function inspect(ask, at, uri) {
  const position = 'Issue(i';
  const decl = { start: at('loop '), end: at('loop i') };
  assert.deepEqual(await ask('definition', position), { uri, range: decl });
  assert.equal((await ask('hover', position)).contents.value, 'loop i: int');
  const refs = await ask('references', position, { context: { includeDeclaration: true } });
  assert.ok(refs.every(ref => ref.uri === uri));
  const ranges = refs.map(ref => ref.range);
  assert.equal(ranges.length, 11);
  assert.deepEqual(ranges[0], decl);
  assert.deepEqual(ranges.at(-1), { start: at('Item('), end: at('Item(i') });
  const marks = await ask('documentHighlight', position);
  assert.deepEqual(marks, ranges.map((range, i) => ({ range, kind: i === 0 ? 3 : 2 })));
  const edits = await ask('rename', position, { newName: 'sourceIndex' });
  assert.deepEqual(edits.changes, { [uri]: ranges.map(range => ({ range, newText: 'sourceIndex' })) });
}

exports.verify = async (exe, root) => {
  const dir = exports.sample(exe, root);
  const first = item(0, 'A1', { label: '泵😀', kg: 2.5 });
  const third = item(2, 'C3', { quantity: 0, active: false });
  await samples.run(exe, dir, path.join(dir, 'valid.json'), {
    received: 4, valid: [first, item(1, 'B2', { quantity: 2 }), third, item(3, 'D4')], issues: []
  }, 0);
  await samples.run(exe, dir, path.join(dir, 'sample.json'), {
    received: 4, valid: [first, third], issues: [
      { row: 1, field: 'quantity', reason: 'negative quantity' },
      { row: 1, field: 'active', reason: 'expected JSON boolean' },
      { row: 3, field: 'sku', reason: 'missing JSON field' }
    ]
  }, 1);
  const next = path.join(dir, '--货 架 & 😀.json');
  fs.writeFileSync(next, '[null, {"sku":"ok","label":""}]\r\n');
  await samples.run(exe, dir, next, {
    received: 2, valid: [item(1, 'ok', { label: '' })],
    issues: [{ row: 0, field: '$', reason: 'expected JSON object' }]
  }, 1);
  await samples.language(exe, dir, exports.calls, inspect);
  const result = await testFile(exe, dir, path.join(dir, 'library_test.gr'),
    { coverage: true }, AbortSignal.timeout(60000));
  assert.deepEqual(result.errors, []);
  assert.equal(result.tests.length, 8);
  assert.ok(result.tests.every(t => t.status === 'passed'));
  assert.equal(result.coverage.size, 1);
  const lines = coverageLines([...result.coverage.values()][0]);
  assert.equal(lines.length, 40);
  assert.ok(lines.every(([, row]) => row.hit));
  const branches = lines.flatMap(([, row]) => row.branches);
  assert.equal(branches.length, 26);
  assert.ok(branches.every(b => b.hit));
  console.log('Verified Gora 2.8 inventory, four defaults, local navigation and 8 tests with 40 lines and 26 branches');
};

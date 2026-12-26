const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const samples = require('./samples.cjs');
const { testFile } = require('../out/testProcess');
const { coverageLines } = require('../out/reports');

exports.sample = (exe, root) => samples.sample(exe, root, 'readings');

exports.calls = ['int', 'string', 'float', 'bool'].map(type =>
  ['json.get_' + type + '(row,', 'std/json.get_' + type + '(object, key): result[' + type + ', string]', 1]);

exports.fields = { id: 'int', label: 'string', celsius: 'float', enabled: 'bool' };

async function inspect(ask, at, uri) {
  const fields = await ask('completion', 'if row.');
  assert.deepEqual(fields, Object.entries(exports.fields).map(([label, type]) => ({
    label, kind: 5, detail: 'Reading.' + label + ': ' + type
  })));
  const hover = await ask('hover', 'row.cels');
  assert.deepEqual(hover.contents, { kind: 'plaintext', value: 'Reading.celsius: float' });
  assert.deepEqual(await ask('definition', 'row.cels'), {
    uri, range: { start: at('label: string, '), end: at('label: string, celsius') }
  });
}

exports.verify = async (exe, root) => {
  const dir = exports.sample(exe, root);
  const input = path.join(dir, 'sample.json');
  const rows = JSON.parse(fs.readFileSync(input, 'utf8'));
  assert.deepEqual(rows.map(r => r.id), [10, 11, 12, 13]);
  await samples.run(exe, dir, input, { received: 4, alerts: rows.slice(2) }, 0);
  const next = path.join(root, '--第二 批 & 😀.json');
  rows[1].id = '11';
  fs.writeFileSync(next, JSON.stringify(rows));
  await samples.run(exe, dir, next, { error: 'row 1: id: expected JSON integer' }, 1);
  fs.writeFileSync(next, '[]');
  await samples.run(exe, dir, next, { received: 0, alerts: [] }, 0);
  await samples.language(exe, dir, exports.calls, inspect);
  const result = await testFile(exe, dir, path.join(dir, 'library_test.gr'),
    { coverage: true }, AbortSignal.timeout(60000));
  assert.deepEqual(result.errors, []);
  assert.equal(result.tests.length, 7);
  assert.ok(result.tests.every(t => t.status === 'passed'));
  assert.equal(result.coverage.size, 1);
  const lines = coverageLines([...result.coverage.values()][0]);
  assert.equal(lines.length, 27);
  assert.ok(lines.every(([, row]) => row.hit));
  const branches = lines.flatMap(([, row]) => row.branches);
  assert.equal(branches.length, 28);
  assert.ok(branches.every(b => b.hit));
  console.log('Verified Gora 2.7 record arrays, four getters, field navigation and 7 tests with 27 lines and 28 branches');
};

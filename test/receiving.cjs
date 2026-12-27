const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const samples = require('./samples.cjs');

exports.sample = (exe, root) => samples.sample(exe, root, 'receiving');
exports.calls = [
  ['dict.get_or(counts, sku,', 'std/dict.get_or(dict, key, fallback)', 2]
];

async function inspect(ask, at, uri, capabilities) {
  assert.equal(capabilities.inlayHintProvider, true);
  const range = { start: at('Count('), end: at('Count(i, 0, 0)') };
  assert.deepEqual(await ask('inlayHint', undefined, { range }), [
    ['Count(', 'first:'], ['Count(i, ', 'lines:'], ['Count(i, 0, ', 'quantity:']
  ].map(([prefix, label]) => ({ position: at(prefix), label, kind: 2, paddingRight: true })));
  for (const [prefix, name, type] of [['loop sku', 'sku', 'string'], ['loop key', 'key', 'string'], ['loop i', 'i', 'int']]) {
    assert.equal((await ask('hover', prefix)).contents.value, 'loop ' + name + ': ' + type);
  }
  const end = at('loop sku');
  const declaration = { start: { line: end.line, character: end.character - 'sku'.length }, end };
  assert.deepEqual(await ask('definition', 'Group(sku'), { uri, range: declaration });
  const refs = await ask('references', 'loop sku', { context: { includeDeclaration: true } });
  assert.equal(refs.length, 2);
  assert.ok(refs.every(ref => ref.uri === uri));
}

exports.verify = async (exe, root) => {
  const dir = exports.sample(exe, root);
  const pump = { sku: '泵😀', first: 0, lines: 2, quantity: 5 };
  const a = { sku: 'A', first: 2, lines: 1, quantity: 1 };
  const bad = path.join(dir, 'sample.json');
  await samples.run(exe, dir, bad, {
    received: 5, accepted: 4, distinct: 3,
    groups: [pump, a, { sku: 'B', first: 4, lines: 1, quantity: 0 }],
    issues: [{ row: 1, field: 'quanity', reason: 'unexpected field' }]
  }, 1);
  const valid = {
    received: 5, accepted: 5, distinct: 3,
    groups: [pump, { sku: 'B', first: 1, lines: 2, quantity: 4 }, a],
    issues: []
  };
  fs.writeFileSync(bad, fs.readFileSync(bad, 'utf8').replace('"quanity"', '"quantity"'));
  assert.deepEqual(fs.readFileSync(bad), fs.readFileSync(path.join(dir, 'valid.json')));
  await samples.run(exe, dir, bad, valid, 0);
  await samples.language(exe, dir, exports.calls, inspect);
  await samples.coverage(exe, dir, 10, 41, 28);
  console.log('Verified Gora 2.9 receiving, dictionary pairs, get_or, field hints and 10 tests with 41 lines and 28 branches');
};

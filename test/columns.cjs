const fs = require('node:fs');
const path = require('node:path');
const samples = require('./samples.cjs');

exports.sample = (exe, root) => samples.sample(exe, root, 'telemetry');

exports.calls = [
  ['above(batch,', 'above(batch: Batch, threshold: float): result[Alerts, string]', 1],
  ['Batch(ids, names,', 'Batch(ids: [int], labels: [string], celsius: [float], enabled: [bool])', 2],
  ['Alerts(ids, names,', 'Alerts(ids: [int], labels: [string], celsius: [float])', 2],
  ...['int', 'float', 'bool', 'string'].map(t =>
    ['json.as_' + t + 's(', 'std/json.as_' + t + 's(value): result[[' + t + '], string]', 0])
];

exports.verify = async (exe, root) => {
  const dir = exports.sample(exe, root);
  const input = path.join(root, '--输入 & 读数.json');
  const batch = { ids: [1, 2, 3], labels: ['A', 'B', '泵😀'], celsius: [79.5, 95, 80], enabled: [true, false, true] };
  async function run(expected, status) {
    fs.writeFileSync(input, JSON.stringify(batch));
    await samples.run(exe, dir, input, expected, status);
  }
  await run({ ids: [3], labels: ['泵😀'], celsius: [80] }, 0);
  batch.ids[1] = '2';
  await run({ error: 'ids: at index 1: expected JSON integer' }, 1);
  await samples.language(exe, dir, exports.calls);
  console.log('Verified Gora 2.6 input paths, JSON columns and seven call signatures');
};

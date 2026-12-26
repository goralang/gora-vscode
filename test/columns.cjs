// Shared with the editor test so the SDK and the client see the same calls.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { StreamMessageReader, StreamMessageWriter, createMessageConnection } = require('vscode-jsonrpc/node');
const { invocation } = require('../out/gorac');

exports.sample = (exe, root) => {
  const dir = path.join(root, '采样 & demo');
  fs.cpSync(path.join(path.dirname(fs.realpathSync(exe)), 'examples', 'telemetry'), dir, { recursive: true });
  return dir;
};

exports.calls = [
  ['above(batch,', 'above(batch: Batch, threshold: float): result[Alerts, string]', 1],
  ['Batch(ids, names,', 'Batch(ids: [int], labels: [string], celsius: [float], enabled: [bool])', 2],
  ['Alerts(ids, names,', 'Alerts(ids: [int], labels: [string], celsius: [float])', 2],
  ...['int', 'float', 'bool', 'string'].map(t =>
    ['json.as_' + t + 's(', 'std/json.as_' + t + 's(value): result[[' + t + '], string]', 0])
];

async function signatures(exe, cwd) {
  const server = spawn(exe, ['lsp', '--stdio'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const rpc = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(server.stdin));
  const timer = setTimeout(() => server.kill(), 15000);
  try {
    rpc.listen();
    const init = await rpc.sendRequest('initialize', { rootUri: pathToFileURL(cwd).href, capabilities: {} });
    assert.deepEqual(init.capabilities.signatureHelpProvider, {
      triggerCharacters: ['(', ','], retriggerCharacters: [')']
    });
    await rpc.sendNotification('initialized', {});
    const file = path.join(cwd, 'library.gr');
    const text = fs.readFileSync(file, 'utf8');
    const uri = pathToFileURL(file).href;
    await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'gora', version: 1, text } });
    for (const [key, label, active] of exports.calls) {
      const start = text.indexOf(key);
      assert.ok(start >= 0, key);
      const lines = text.slice(0, start + key.length).split('\n');
      const result = await rpc.sendRequest('textDocument/signatureHelp', {
        textDocument: { uri }, position: { line: lines.length - 1, character: lines.at(-1).length }
      });
      assert.equal(result.signatures[result.activeSignature].label, label);
      assert.equal(result.activeParameter, active);
    }
    await rpc.sendRequest('shutdown', null);
    await rpc.sendNotification('exit');
  } finally {
    clearTimeout(timer);
    rpc.dispose();
    server.kill();
  }
}

exports.verify = async (exe, root) => {
  const dir = exports.sample(exe, root);
  const input = path.join(root, '--输入 & 读数.json');
  const batch = { ids: [1, 2, 3], labels: ['A', 'B', '泵😀'], celsius: [79.5, 95, 80], enabled: [true, false, true] };
  async function run(expected, status) {
    fs.writeFileSync(input, JSON.stringify(batch));
    const { cwd, args } = await invocation('runFileWithInput', path.join(dir, 'main.gr'), root, 'ignored.gr', input);
    const result = spawnSync(exe, args, { cwd, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), expected);
  }
  await run({ ids: [3], labels: ['泵😀'], celsius: [80] }, 0);
  batch.ids[1] = '2';
  await run({ error: 'ids: at index 1: expected JSON integer' }, 1);
  await signatures(exe, dir);
  console.log('Verified Gora 2.6 input paths, JSON columns and seven call signatures');
};

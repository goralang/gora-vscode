// Shared with the editor test so the SDK and the client see the same calls.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { StreamMessageReader, StreamMessageWriter, createMessageConnection } = require('vscode-jsonrpc/node');
const { invocation } = require('../out/gorac');

exports.sample = (exe, root, example) => {
  const dir = path.join(root, '采样 & ' + example);
  fs.cpSync(path.join(path.dirname(fs.realpathSync(exe)), 'examples', example), dir, { recursive: true });
  return dir;
};

exports.run = async (exe, dir, input, expected, status) => {
  const { cwd, args } = await invocation('runFileWithInput', path.join(dir, 'main.gr'), path.dirname(dir), 'ignored.gr', input);
  const result = spawnSync(exe, args, { cwd, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, status, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), expected);
};

exports.language = async (exe, cwd, calls, inspect) => {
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
    function at(key) {
      const start = text.indexOf(key);
      assert.ok(start >= 0, key);
      const lines = text.slice(0, start + key.length).split('\n');
      return { line: lines.length - 1, character: lines.at(-1).length };
    }
    const ask = (method, key, extra = {}) => rpc.sendRequest('textDocument/' + method, {
      textDocument: { uri }, position: at(key), ...extra
    });
    for (const [key, label, active] of calls) {
      const result = await ask('signatureHelp', key);
      assert.equal(result.signatures[result.activeSignature].label, label);
      assert.equal(result.activeParameter, active);
    }
    if (inspect) await inspect(ask, at, uri);
    await rpc.sendRequest('shutdown', null);
    await rpc.sendNotification('exit');
  } finally {
    clearTimeout(timer);
    rpc.dispose();
    server.kill();
  }
};

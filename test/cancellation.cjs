// Batch the search and cancellation in one pipe write so even a fast SDK
// sees the cancellation before it can finish the first directory.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { PassThrough } = require('node:stream');
const { pathToFileURL } = require('node:url');
const { CancellationTokenSource, StreamMessageReader, StreamMessageWriter,
  createMessageConnection } = require('vscode-jsonrpc/node');

exports.checkCancellation = async (compiler, root) => {
  const server = spawn(compiler, ['lsp', '--stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
  const input = new PassThrough();
  const rpc = createMessageConnection(new StreamMessageReader(server.stdout), new StreamMessageWriter(input));
  const timer = setTimeout(() => server.kill(), 10000);
  const token = new CancellationTokenSource();
  try {
    rpc.listen();
    input.pipe(server.stdin);
    const uri = pathToFileURL(root).href;
    await rpc.sendRequest('initialize', { rootUri: uri, workspaceFolders: [{ name: 'demo', uri }] });
    await rpc.sendNotification('initialized', {});
    input.unpipe(server.stdin);
    const query = { query: 'diskTwice' };
    const pending = rpc.sendRequest('workspace/symbol', query, token.token);
    token.cancel();
    const next = rpc.sendRequest('workspace/symbol', query);
    // The notification is a write barrier for the preceding three messages.
    await rpc.sendNotification('$/setTrace', { value: 'off' });
    server.stdin.write(input.read());
    input.pipe(server.stdin);
    await assert.rejects(pending, { code: -32800 });
    assert.deepEqual((await next).map(hit => hit.name), ['diskTwice']);
  } finally {
    clearTimeout(timer);
    token.dispose();
    rpc.dispose();
    server.kill();
  }
};

// Test server deliberately offers features that the extension never implements.
const { createMessageConnection, StreamMessageReader, StreamMessageWriter } = require('vscode-jsonrpc/node');
const rpc = createMessageConnection(new StreamMessageReader(process.stdin), new StreamMessageWriter(process.stdout));
rpc.onRequest('initialize', () => ({
  capabilities: { textDocumentSync: 1, hoverProvider: true, documentFormattingProvider: true }
}));
let document;
rpc.onNotification('textDocument/didOpen', ({ textDocument }) => { document = textDocument; });
rpc.onRequest('textDocument/hover', ({ textDocument }) => ({
  contents: document.uri === textDocument.uri ? 'via LSP: ' + document.languageId : 'wrong document'
}));
rpc.onRequest('textDocument/formatting', () => [{
  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
  newText: '// via LSP\n'
}]);
rpc.onRequest('shutdown', () => null);
rpc.onNotification('exit', () => process.exit(0));
rpc.listen();

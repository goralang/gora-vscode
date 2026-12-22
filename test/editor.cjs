const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(probe) {
  for (let i = 0; i < 100; i++) {
    const value = await probe();
    if (value) return value;
    await wait(100);
  }
  throw new Error('Timed out: ' + probe);
}

async function tasks(doc, replace) {
  const listener = require('node:net').createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const ended = [];
  const subscription = vscode.tasks.onDidEndTaskProcess(e => {
    if (e.execution.task.definition.type === 'gora') ended.push(e);
  });
  try {
    await replace('main()=>{print(42)}');
    await doc.save();
    await vscode.commands.executeCommand('gora.run');
    await until(() => ended.length);
    assert.equal(ended[0].exitCode, 0);

    await replace('app ' + port + ' { GET "/ping" => { ret 200 { ok:true } } }');
    await doc.save();
    await vscode.commands.executeCommand('gora.dev');
    await until(async () => {
      try {
        const res = await fetch('http://127.0.0.1:' + port + '/ping', {signal: AbortSignal.timeout(1000)});
        return res.status === 200 && (await res.json()).ok;
      } catch { return false; }
    });
  } finally {
    for (const run of vscode.tasks.taskExecutions) {
      if (run.task.definition.type === 'gora') run.terminate();
    }
    subscription.dispose();
  }
}

exports.run = async function () {
  const mode = process.env.GORA_TEST;
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const file = path.join(root, 'main.gr');
  const doc = await vscode.workspace.openTextDocument(file);
  const editor = await vscode.window.showTextDocument(doc);
  assert.equal(doc.languageId, 'gora');
  const extension = vscode.extensions.getExtension('goralang.gora-vscode');
  await until(() => extension.isActive);
  const command = vscode.commands.executeCommand;
  const diagnostics = uri => vscode.languages.getDiagnostics(uri).filter(d => d.source === 'gorac');
  const original = doc.getText();
  const replace = text => editor.edit(edit => edit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text));
  if (mode === 'lsp') {
    const hover = await until(async () => (await command('vscode.executeHoverProvider', doc.uri, new vscode.Position(0, 1)))[0]);
    assert.match(hover.contents[0].value, /via LSP: gora/);
    const edits = await command('vscode.executeFormatDocumentProvider', doc.uri, { insertSpaces: true, tabSize: 4 });
    assert.equal(edits[0].newText, '// via LSP\n');
  } else if (mode === 'gorac-lsp') {
    const issue = await until(() => diagnostics(doc.uri).find(d => d.code === 'E011'));
    assert.equal(issue.range.start.character, original.indexOf('bad'));
    const library = path.join(root, '库.gr');
    fs.writeFileSync(library, 'pub twice(n)=>n+n');
    await replace('import lib "库.gr"\nmain()=>{print(lib.twice(21))}');
    await until(() => !diagnostics(doc.uri).length);
    const pos = doc.positionAt(doc.getText().indexOf('twice') + 1);
    const [hover] = await command('vscode.executeHoverProvider', doc.uri, pos);
    assert.equal(hover.contents[0].value, new vscode.MarkdownString().appendText('twice(n)').value);
    const [definition] = await command('vscode.executeDefinitionProvider', doc.uri, pos);
    assert.equal(definition.uri.fsPath, library);
    await command('editor.action.formatDocument');
    assert.match(doc.getText(), /main\(\) => \{\r?\n    print\(lib.twice\(21\)\)/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  } else {
    await command('gora.check');
    const [issue] = diagnostics(doc.uri);
    assert.equal(issue.code, 'E011');
    assert.equal(issue.range.start.character, original.indexOf('bad'));
    await replace('main()=>{print(42)}');
    assert.equal(diagnostics(doc.uri).length, 0);
    await command('editor.action.formatDocument');
    assert.match(doc.getText(), /main\(\) => \{\r?\n    print\(42\)/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    await replace('increment(x)=>x+1\nmain()=>{print(increment("3"))}');
    await doc.save();
    const warning = await until(() => diagnostics(doc.uri).find(d => d.code === 'W001'));
    assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
    const library = path.join(root, '库.gr');
    fs.writeFileSync(library, 'pub f()=>bad');
    await replace('import lib "库.gr"\nmain()=>{print(lib.f())}');
    await doc.save();
    await until(() => diagnostics(vscode.Uri.file(library)).find(d => d.code === 'E011'));
    assert.equal(diagnostics(doc.uri).length, 0);
    await tasks(doc, replace);
  }
  console.log('PASSED Gora extension host: ' + mode);
  fs.writeFileSync(path.join(root, 'passed'), mode);
};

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

// A provider can become available shortly after activation or a reconnect.
// Check readiness without applying edits, then run the real action exactly once.
async function format(doc) {
  const command = vscode.commands.executeCommand;
  await until(async () => {
    if (vscode.window.activeTextEditor?.document !== doc) return false;
    const edits = await command('vscode.executeFormatDocumentProvider', doc.uri, { tabSize: 4, insertSpaces: true });
    return edits?.length;
  });
  const version = doc.version;
  await command('editor.action.formatDocument');
  await until(() => doc.version > version);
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

async function runFile(root) {
  const dir = path.join(root, '子目录 with spaces');
  fs.mkdirSync(dir);
  const selected = vscode.Uri.file(path.join(dir, '甲 & 乙.gr'));
  const proof = path.join(dir, 'ran.txt');
  fs.writeFileSync(selected.fsPath, [
    'main() => {',
    '    write_file("ran.txt", "selected") ? {',
    '        ok(done) => { print("done") }',
    '        err(reason) => { exit(1) }',
    '    }',
    '}'
  ].join('\n'));
  const ended = [];
  const sub = vscode.tasks.onDidEndTaskProcess(e => {
    if (e.execution.task.definition.type === 'gora') ended.push(e);
  });
  async function run(...args) {
    const index = ended.length;
    await vscode.commands.executeCommand('gora.runFile', ...args);
    const result = await until(() => ended[index]);
    assert.equal(result.exitCode, 0);
    assert.equal(result.execution.task.definition.command, 'runFile');
    assert.equal(fs.readFileSync(proof, 'utf8'), 'selected');
    fs.unlinkSync(proof);
  }
  try {
    // Explorer must be able to activate the extension before any editor opens.
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    assert.equal(vscode.window.activeTextEditor, undefined);
    await run(selected);
    assert.ok(!vscode.workspace.textDocuments.some(doc => doc.fileName === selected.fsPath));
    // The active editor and configured entry both point at an invalid program.
    const other = await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, 'main.gr')));
    await run(selected);
    assert.equal(vscode.window.activeTextEditor.document.fileName, other.document.fileName);
    const editor = await vscode.window.showTextDocument(selected);
    await run();
    assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// unsaved\n')));
    await vscode.commands.executeCommand('gora.runFile', selected);
    await wait(300);
    assert.ok(editor.document.isDirty);
    assert.ok(!fs.existsSync(proof));
    assert.equal(ended.length, 3);
    assert.ok(!vscode.tasks.taskExecutions.some(e => e.task.definition.type === 'gora'));
  } finally {
    sub.dispose();
  }
}

async function checkEditor(root, mode) {
  const file = path.join(root, mode === 'project' ? 'demo/src/lib.gr' : 'main.gr');
  const doc = await vscode.workspace.openTextDocument(file);
  const editor = await vscode.window.showTextDocument(doc);
  assert.equal(doc.languageId, 'gora');
  const extension = vscode.extensions.getExtension('goralang.gora-vscode');
  await until(() => extension.isActive);
  const command = vscode.commands.executeCommand;
  const diagnostics = uri => vscode.languages.getDiagnostics(uri).filter(d => d.source === 'gorac');
  const original = doc.getText();
  const replace = text => editor.edit(edit => edit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text));
  if (mode === 'features') {
    await until(() => diagnostics(doc.uri).some(d => d.code === 'E011'));
    await require('./features.cjs').features(root, until);
  } else if (mode === 'fallback') {
    await command('gora.check');
    assert.equal(diagnostics(doc.uri)[0].code, 'E011');
    const conf = vscode.workspace.getConfiguration('gora');
    await conf.update('serverPath', '', vscode.ConfigurationTarget.Global);
    await replace('main()=>{print(unknown)}');
    await until(() => diagnostics(doc.uri).some(d => d.code === 'E011' &&
      d.range.start.character === doc.getText().indexOf('unknown')));
    await conf.update('languageServer', 'cli', vscode.ConfigurationTarget.Global);
    await until(async () => (await vscode.commands.getCommands()).includes('gora.check') &&
      !diagnostics(doc.uri).length);
    await format(doc);
    assert.match(doc.getText(), /main\(\) =>/);
  } else if (mode === 'project') {
    const finished = new Map();
    const subscription = vscode.tasks.onDidEndTaskProcess(e => {
      const task = e.execution.task;
      if (task.definition.type === 'gora') finished.set(task.definition.command, e.exitCode);
    });
    try {
      for (const action of ['run', 'test', 'coverage', 'workCheck', 'workTest']) {
        await command('gora.' + action);
        await until(() => finished.has(action));
        assert.equal(finished.get(action), 0, action);
      }
    } finally {
      subscription.dispose();
    }
  } else if (mode === 'lsp') {
    const hover = await until(async () => (await command('vscode.executeHoverProvider', doc.uri, new vscode.Position(0, 1)))[0]);
    assert.match(hover.contents[0].value, /via LSP: gora/);
    const edits = await command('vscode.executeFormatDocumentProvider', doc.uri, { insertSpaces: true, tabSize: 4 });
    assert.equal(edits[0].newText, '// via LSP\n');
  } else if (mode === 'gorac-lsp' || mode === 'native') {
    const issue = await until(() => diagnostics(doc.uri).find(d => d.code === 'E011'));
    assert.equal(issue.range.start.character, original.indexOf('bad'));
    const library = path.join(root, '库.gr');
    fs.writeFileSync(library, 'pub twice(n)=>n+n');
    await replace('import lib "库.gr"\nmain()=>{print(lib.twice(21))}');
    await until(() => !diagnostics(doc.uri).length);
    if (mode === 'native') {
      fs.writeFileSync(library, 'pub twice(n)=>bad');
      await until(() => diagnostics(vscode.Uri.file(library)).find(d => d.code === 'E011'));
      fs.writeFileSync(library, 'pub twice(n)=>n+n');
      await until(() => !diagnostics(vscode.Uri.file(library)).length);
      await command('gora.restartLanguageServer');
    }
    const pos = doc.positionAt(doc.getText().indexOf('twice') + 1);
    const hover = await until(async () => (await command('vscode.executeHoverProvider', doc.uri, pos))[0]);
    assert.equal(hover.contents[0].value, new vscode.MarkdownString().appendText('twice(n)').value);
    const [definition] = await command('vscode.executeDefinitionProvider', doc.uri, pos);
    assert.equal(definition.uri.fsPath, library);
    await format(doc);
    assert.match(doc.getText(), /main\(\) => \{\r?\n    print\(lib.twice\(21\)\)/);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
  } else {
    await command('gora.check');
    const [issue] = diagnostics(doc.uri);
    assert.equal(issue.code, 'E011');
    assert.equal(issue.range.start.character, original.indexOf('bad'));
    await replace('main()=>{print(42)}');
    assert.equal(diagnostics(doc.uri).length, 0);
    await format(doc);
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
}

exports.run = async function () {
  const mode = process.env.GORA_TEST;
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  if (mode === 'run-file') await runFile(root);
  else if (mode === 'input-file') await require('./input.cjs').verify(root, until);
  else if (mode === 'columns') await require('./hints.cjs').verify(root, until);
  else if (mode === 'rows') await require('./rowEditor.cjs').verify(root, until);
  else if (mode === 'inventory' || mode === 'inventory-lsp') await require('./inventoryEditor.cjs').verify(root, mode, until);
  else if (mode === 'receiving' || mode === 'receiving-lsp') await require('./receivingEditor.cjs').verify(root, mode, until);
  else if (['test-file', 'testing', 'test-control', 'multi-root'].includes(mode)) await require('./testing.cjs').verify(root, mode, until);
  else await checkEditor(root, mode);
  console.log('PASSED Gora extension host: ' + mode);
  fs.writeFileSync(path.join(root, 'passed'), mode);
};

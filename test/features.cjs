const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const vscode = require('vscode');

async function symbols(root, until) {
  const file = path.join(root, '未打开.gr');
  fs.writeFileSync(file, 'pub diskTwice(n: int): int => n + n');
  const search = query => vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', query);
  const find = name => until(async () => (await search(name)).find(hit => hit.name === name));
  const hit = await find('diskTwice');
  assert.equal(hit.location.uri.fsPath, file);
  assert.ok(!vscode.workspace.textDocuments.some(doc => doc.fileName === file));

  const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
  const doc = editor.document;
  await editor.edit(edit => edit.replace(doc.lineAt(0).range, 'pub editedTwice(n: int): int => n + n'));
  assert.equal((await find('editedTwice')).location.uri.fsPath, file);
  assert.deepEqual(await search('diskTwice'), []);
  assert.ok(doc.isDirty);
  await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  await find('diskTwice');
}

async function snippets(root) {
  const cases = [
    ['Typed function', '', '\nmain() => { print(twice(21)) }', '42'],
    ['Loop with early exit', 'main() => {\n', '\n}', '1'],
    ['JSON integer field', '', String.raw`
main() => {
    readPort("{\"port\":8080}") ? {
        ok(port) => { print(port) }
        err(reason) => { print(reason) }
    }
}`, '8080']
  ];
  for (const [index, [name, before, after, output]] of cases.entries()) {
    const file = path.join(root, 'snippet' + index + '.gr');
    fs.writeFileSync(file, before + after);
    const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
    const pos = editor.document.positionAt(before.length);
    editor.selection = new vscode.Selection(pos, pos);
    await vscode.commands.executeCommand('editor.action.insertSnippet', { langId: 'gora', name: 'Gora 2.3 · ' + name });
    await vscode.commands.executeCommand('leaveSnippet');
    assert.ok(editor.document.isDirty, name);
    assert.ok(await editor.document.save());
    const result = execFileSync(process.env.GORAC, ['run', file], { cwd: root, encoding: 'utf8', timeout: 20000 });
    assert.equal(result.trim(), output, name);
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  }
}

exports.features = async (root, until) => {
  await symbols(root, until);
  await require('./cancellation.cjs').checkCancellation(process.env.GORAC, root);
  await snippets(root);
};

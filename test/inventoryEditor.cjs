const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { sample, calls } = require('./inventory.cjs');
const { insert } = require('./insert.cjs');
const command = vscode.commands.executeCommand;

async function navigation(dir, until) {
  const file = path.join(dir, 'library.gr');
  const original = fs.readFileSync(file, 'utf8');
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
  const doc = editor.document;
  const probe = '\nprobe(rows:[Item])=>{loop i,row in rows{print("😀",i,row.sku) if i>1{loop i,v in [i]{print(i,v)}}} ret 1}\n';
  assert.ok(await editor.edit(e => e.insert(doc.positionAt(original.length), probe)));
  function after(key) {
    const at = doc.getText().indexOf(key);
    assert.ok(at >= 0, key);
    return doc.positionAt(at + key.length);
  }
  const pos = after('print("😀",i');
  await until(async () => {
    const views = await command('vscode.executeHoverProvider', doc.uri, pos);
    return views?.some(h => h.contents.some(t => t.value === new vscode.MarkdownString().appendText('loop i: int').value));
  });
  // The inner iterable can see the outer index, the inner body cannot.
  const source = doc.getText();
  const expected = ['i,row in rows', 'i,row.sku', 'i>1', 'i]{print(i,v)'].map(s => source.indexOf(s));
  const offsets = items => items.map(x => doc.offsetAt(x.range.start)).sort((a, b) => a - b);
  const refs = await command('vscode.executeReferenceProvider', doc.uri, pos);
  assert.deepEqual(offsets(refs), expected);
  const defs = await command('vscode.executeDefinitionProvider', doc.uri, pos);
  assert.equal(doc.offsetAt((defs[0].range ?? defs[0].targetSelectionRange).start), expected[0]);
  const marks = await command('vscode.executeDocumentHighlights', doc.uri, pos);
  assert.deepEqual(offsets(marks), expected);
  assert.deepEqual(offsets(marks.filter(m => m.kind === vscode.DocumentHighlightKind.Write)), [expected[0]]);
  assert.deepEqual(offsets(marks.filter(m => m.kind === vscode.DocumentHighlightKind.Read)), expected.slice(1));
  const edits = await command('vscode.executeDocumentRenameProvider', doc.uri, pos, 'position');
  assert.deepEqual(offsets(edits.get(doc.uri)), expected);
  assert.ok(await vscode.workspace.applyEdit(edits));
  assert.equal(doc.getText(), original + probe.replace('i,row in', 'position,row in')
    .replace('i,row.sku', 'position,row.sku').replace('i>1', 'position>1').replace('[i]', '[position]'));
  for (const [key, label, active] of calls) {
    const hints = await command('vscode.executeSignatureHelpProvider', doc.uri, after(key), ',');
    assert.equal(hints.signatures[0].label, label);
    assert.equal(hints.activeParameter, active);
  }
  const items = await command('vscode.executeCompletionItemProvider', doc.uri, after('position,row.'), '.');
  const fields = items.items.filter(k => k.kind === vscode.CompletionItemKind.Field);
  assert.deepEqual(fields.map(k => k.label).sort(), ['active', 'kg', 'label', 'quantity', 'row', 'sku']);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  await command('workbench.action.revertAndCloseActiveEditor');
}

async function correctInput(dir, until) {
  const source = vscode.Uri.file(path.join(dir, 'main.gr'));
  const chosen = vscode.Uri.file(path.join(dir, 'zz 预检 & 😀.json'));
  const good = fs.readFileSync(path.join(dir, 'valid.json'), 'utf8');
  fs.copyFileSync(path.join(dir, 'sample.json'), chosen.fsPath);
  const ended = [];
  const sub = vscode.tasks.onDidEndTaskProcess(e => {
    if (e.execution.task.definition.type === 'gora') ended.push(e);
  });
  try {
    const pick = command('gora.runFileWithInput', source);
    await new Promise(resolve => setTimeout(resolve, 500));
    await command('quickInput.last');
    await command('quickInput.accept');
    await pick;
    const first = await until(() => ended.shift());
    assert.equal(first.exitCode, 1);
    assert.deepEqual(first.execution.task.execution.args, ['run', source.fsPath, '--', chosen.fsPath]);
    await command('gora.openLastInput', source);
    const editor = await until(() => {
      const active = vscode.window.activeTextEditor;
      return active?.document.fileName === chosen.fsPath && active;
    });
    const doc = editor.document;
    assert.ok(await editor.edit(e => e.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), good)));
    assert.ok(await doc.save());
    await command('gora.runFileWithLastInput', source);
    const second = await until(() => ended.shift());
    assert.equal(second.execution.task.definition.command, 'runFileWithLastInput');
    assert.equal(second.exitCode, 0);
    assert.deepEqual(second.execution.task.execution.args, first.execution.task.execution.args);
    await command('gora.forgetLastInput', source);
    assert.equal(fs.readFileSync(chosen.fsPath, 'utf8'), good);
    await command('workbench.action.closeActiveEditor');
  } finally {
    sub.dispose();
  }
}

exports.verify = async (root, mode, until) => {
  const dir = sample(process.env.GORAC, root);
  await navigation(dir, until);
  console.log('Verified Gora 2.8 unsaved indexed loop, local references, read/write highlights, rename and four defaults');
  if (mode === 'inventory-lsp') return;
  await insert(root, 'grloopi', '', '0 10\n1 20');
  for (const [type, value] of Object.entries({ int: 9, string: '泵😀', float: 0.25, bool: false })) {
    await insert(root, 'grdefault', `parse(raw: string): result[${type}, string] => {
    let row = json.decode(raw)?
    ret readOr(row, ${JSON.stringify(value)})
}
main() => {
    parse("{}") ? {
        ok(found) => { print(found) }
        err(reason) => { print(reason) }
    }
}`, String(value), type);
  }
  await correctInput(dir, until);
  console.log('Verified grloopi, grdefault and inventory correction from exit 1 to exit 0 on the same file');
};

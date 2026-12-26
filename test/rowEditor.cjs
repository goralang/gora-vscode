const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { sample, calls, fields } = require('./rows.cjs');
const { insert } = require('./insert.cjs');
const command = vscode.commands.executeCommand;

function after(doc, marker) {
  const start = doc.getText().indexOf(marker);
  assert.ok(start >= 0, marker);
  return doc.positionAt(start + marker.length);
}

async function navigation(root, until) {
  const dir = sample(process.env.GORAC, root);
  const file = path.join(dir, 'library.gr');
  const original = fs.readFileSync(file, 'utf8');
  const library = await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: false });
  const model = library.document;
  async function members(doc, key, expected = fields) {
    const pos = after(doc, key);
    const items = await until(async () => {
      const result = await command('vscode.executeCompletionItemProvider', doc.uri, pos, '.');
      const list = result?.items.filter(item => item.kind === vscode.CompletionItemKind.Field);
      if (list?.some(item => item.label === Object.keys(expected).at(-1))) return list;
    });
    assert.deepEqual(items.map(item => item.label).sort(), Object.keys(expected).sort());
    for (const item of items) assert.equal(item.detail, 'Reading.' + item.label + ': ' + expected[item.label]);
  }
  async function resolve(doc, key, field) {
    const pos = after(doc, key);
    const detail = new vscode.MarkdownString().appendText('Reading.' + field + ': float').value;
    const views = await command('vscode.executeHoverProvider', doc.uri, pos);
    assert.ok(views.some(h => h.contents.some(t => t.value === detail)), detail);
    const [def] = await command('vscode.executeDefinitionProvider', doc.uri, pos);
    assert.equal((def.uri ?? def.targetUri).fsPath, file);
    const range = def.range ?? def.targetSelectionRange;
    assert.equal(model.getText(range), field);
    assert.equal(model.offsetAt(range.start), model.getText().indexOf(field + ': float'));
  }
  await members(model, 'if row.');
  await resolve(model, 'row.cels', 'celsius');
  for (const [key, label, active] of calls) {
    const sign = await command('vscode.executeSignatureHelpProvider', model.uri, after(model, key), ',');
    assert.equal(sign.signatures[0].label, label);
    assert.equal(sign.activeParameter, active);
  }

  const user = path.join(dir, '使用.gr');
  const base = 'import lib "library.gr"\r\nmain() => {}\r\n';
  fs.writeFileSync(user, base);
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(user), { preview: false });
  const doc = editor.document;
  const key = 'report.alerts[0].';
  const prefix = 'show(report: lib.Report) => { print("温度😀", ' + key;
  assert.ok(await editor.edit(edit => edit.insert(doc.positionAt(base.length), prefix)));
  await members(doc, key);
  assert.ok(await editor.edit(edit => edit.insert(doc.positionAt(doc.getText().length), 'celsius) }')));
  await resolve(doc, key + 'cels', 'celsius');
  // Unsaved edits in both documents must affect the result, including the
  // target range of the definition after moving the type down one line.
  const changes = new vscode.WorkspaceEdit();
  changes.replace(model.uri, new vscode.Range(model.positionAt(0), model.positionAt(original.length)),
    '\n' + original.replaceAll('celsius', 'kelvin'));
  const start = after(doc, key);
  changes.replace(doc.uri, new vscode.Range(start, start.translate(0, 7)), 'kelvin');
  assert.ok(await vscode.workspace.applyEdit(changes));
  assert.ok(doc.isDirty && model.isDirty);
  await members(doc, key, { id: 'int', label: 'string', enabled: 'bool', kelvin: 'float' });
  await resolve(doc, key + 'kel', 'kelvin');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(fs.readFileSync(user, 'utf8'), base);
  await command('workbench.action.revertAndCloseActiveEditor');
  await vscode.window.showTextDocument(model);
  await command('workbench.action.revertAndCloseActiveEditor');
}

exports.verify = async (root, until) => {
  await navigation(root, until);
  await insert(root, 'grrow', String.raw`parse(raw: string): result[[Sensor], string] => {
    let doc = json.decode(raw)?
    ret readRows(doc)
}
main() => {
    parse("[{\"id\":1,\"label\":\"泵😀\",\"celsius\":81.5,\"enabled\":true}]") ? {
        ok(rows) => { print(rows[0].label) }
        err(reason) => { print(reason) }
    }
}`, '泵😀');
  for (const [type, value] of Object.entries({ int: 9, string: '泵😀', float: 81.5, bool: true })) {
    const raw = JSON.stringify(JSON.stringify({ id: value }));
    await insert(root, 'grfield', `parse(raw: string): result[${type}, string] => {
    let row = json.decode(raw)?
    ret readField(row)
}
main() => {
    parse(${raw}) ? {
        ok(found) => { print(found) }
        err(reason) => { print(reason) }
    }
}`, String(value), type);
  }
  console.log('Verified Gora 2.7 fields, cross-file unsaved edits, incomplete dot and both snippets');
};

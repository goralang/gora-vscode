const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { sample, calls } = require('./columns.cjs');
const { insert } = require('./insert.cjs');
const command = vscode.commands.executeCommand;

async function hints(root, until) {
  const dir = sample(process.env.GORAC, root);
  const file = path.join(dir, 'library.gr');
  const original = fs.readFileSync(file, 'utf8');
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
  const doc = editor.document;
  async function expect(key, label, active) {
    const offset = doc.getText().indexOf(key);
    assert.ok(offset >= 0, key);
    const pos = doc.positionAt(offset + key.length);
    const result = await until(async () => {
      const value = await command('vscode.executeSignatureHelpProvider', doc.uri, pos, key.at(-1));
      if (value?.signatures[0]?.label === label) return value;
    });
    assert.equal(result.signatures.length, 1);
    assert.equal(result.activeSignature, 0);
    assert.equal(result.activeParameter, active);
    const parameter = result.signatures[0].parameters[active].label;
    assert.ok(label.includes(parameter));
  }
  for (const args of calls) await expect(...args);
  const partial = 'pick(xs: [string], limit: float): bool => true\nmain() => { print(pick(["泵😀", "A,B"],';
  assert.ok(await editor.edit(edit =>
    edit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(original.length)), partial)));
  await expect('"A,B"],', 'pick(xs: [string], limit: float): bool', 1);
  assert.ok(doc.isDirty);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  await command('workbench.action.revertAndCloseActiveEditor');
}

exports.verify = async (root, until) => {
  await hints(root, until);
  await insert(root, 'grbatch',
    'main() => { let batch = Batch([1], ["pump"], [81.5], [true]) print(batch.celsius[0]) }', '81.5');
  for (const [type, ids] of Object.entries({
    int: [1, 2], string: ['A', '泵😀'], float: [1, 0.5], bool: [true, false]
  })) {
    const raw = JSON.stringify(JSON.stringify({ ids }));
    await insert(root, 'grcolumn', `main() => {
    readColumn(${raw}) ? {
        ok(values) => { print(len(values)) }
        err(reason) => { print(reason) }
    }
}`, '2', type);
  }
};

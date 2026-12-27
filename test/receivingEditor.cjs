const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const { sample, calls } = require('./receiving.cjs');
const { correctInput } = require('./input.cjs');
const { insert } = require('./insert.cjs');
const command = vscode.commands.executeCommand;

exports.verify = async (root, mode, until) => {
  const dir = sample(process.env.GORAC, root);
  const file = path.join(dir, 'library.gr');
  const original = fs.readFileSync(file, 'utf8');
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc, { preview: false });
  function after(marker) {
    const offset = doc.getText().indexOf(marker);
    assert.ok(offset >= 0, marker);
    return doc.positionAt(offset + marker.length);
  }
  function check(hints, prefix, label) {
    const found = hints.find(h => h.position.isEqual(after(prefix)));
    assert.ok(found, prefix);
    assert.equal(found.label, label + ':');
    assert.equal(found.kind, vscode.InlayHintKind.Parameter);
    assert.equal(found.paddingRight, true);
  }
  for (const [marker, label] of [['loop sku', 'loop sku: string'], ['loop key', 'loop key: string'], ['loop i', 'loop i: int']]) {
    await until(async () => {
      const views = await command('vscode.executeHoverProvider', doc.uri, after(marker));
      return views.some(h => h.contents.some(c => c.value === new vscode.MarkdownString().appendText(label).value));
    });
  }
  const [[prefix, label, index]] = calls;
  const info = await command('vscode.executeSignatureHelpProvider', doc.uri, after(prefix), ',');
  assert.equal(info.signatures[info.activeSignature].label, label);
  assert.equal(info.activeParameter, index);
  const fetch = () => command('vscode.executeInlayHintProvider', doc.uri,
    new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)));
  const hints = await until(async () => {
    const rows = await fetch();
    return rows?.length && rows;
  });
  check(hints, 'Count(', 'first');
  check(hints, 'Count(i, ', 'lines');
  check(hints, 'Count(i, 0, ', 'quantity');
  check(hints, 'Report(', 'received');
  check(hints, 'Report(len(doc), accepted, ', 'distinct');
  assert.ok(!hints.some(h => h.position.isEqual(after('Group('))));

  const edits = await command('vscode.executeDocumentRenameProvider', doc.uri, after('loop sku'), 'code');
  assert.equal(edits.get(doc.uri).length, 2);
  assert.ok(await vscode.workspace.applyEdit(edits));
  assert.ok(doc.getText().includes('loop code, total in counts') && doc.getText().includes('Group(code,'));
  const live = await until(async () => {
    const rows = await fetch();
    return rows?.some(h => h.position.isEqual(after('Group('))) && rows;
  });
  check(live, 'Group(', 'sku');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  await command('workbench.action.revertAndCloseActiveEditor');
  console.log('Verified Gora 2.9 dictionary key hovers, get_or signature and live field hints after rename');
  if (mode === 'receiving-lsp') return;
  await insert(root, 'grpair', '', 'B 0\nA 2');
  await insert(root, 'grdict', '', '2\n泵😀 2\nB 1');
  await correctInput(dir, until, true);
  console.log('Verified grpair, grdict and rerunning from corrected input with exit 1 then 0');
};

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const vscode = require('vscode');
const command = vscode.commands.executeCommand;

// Use the snippets that were actually installed, including all linked tab stops.
exports.insert = async (root, prefix, after, expected, type) => {
  const ext = vscode.extensions.getExtension('goralang.gora-vscode');
  const snippets = JSON.parse(fs.readFileSync(path.join(ext.extensionPath, 'snippets/gora.json'), 'utf8'));
  const name = Object.keys(snippets).find(k => snippets[k].prefix === prefix);
  assert.ok(name, prefix);
  const file = path.join(root, prefix + (type || '') + '.gr');
  const pair = prefix === 'grpair';
  const loop = prefix === 'grloopi' || pair;
  const before = pair
    ? 'import dict "std/dict"\nmain() => {\nlet~ counts = dict.new()\ncounts["B"] = 0\ncounts["A"] = 2'
    : 'main() => {';
  fs.writeFileSync(file, loop ? before + '\n\n}\n' : '\n' + after);
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
  const line = loop ? before.split('\n').length : 0;
  editor.selection = new vscode.Selection(line, 0, line, 0);
  await command('editor.action.insertSnippet', { langId: 'gora', name });
  if (loop) {
    assert.equal(editor.document.getText(editor.selection), pair ? 'key' : 'i');
    await command('type', { text: pair ? 'sku' : 'idx' });
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(editor.document.getText(editor.selection), pair ? 'value' : 'item');
    await command('type', { text: 'entry' });
  } else if (prefix === 'grdict') {
    assert.ok(editor.document.getText().includes('loop sku in ["A", "B", "A"] {'));
    assert.equal(editor.document.getText(editor.selection), 'counts');
    await command('type', { text: 'totals' });
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(editor.document.getText(editor.selection), 'sku');
    await command('type', { text: 'id' });
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(editor.document.getText(editor.selection), '["A", "B", "A"]');
    // Replace the literal in one edit. Typing a whole expression through
    // VS Code's type command can insert another closing quote and bracket.
    assert.ok(await editor.edit(edit => edit.replace(editor.selection, '["泵😀", "B", "泵😀"]')));
  } else if (prefix === 'grrow') {
    assert.equal(editor.document.getText(editor.selection), 'Reading');
    await command('type', { text: 'Sensor' });
  } else if (type && type !== 'int') {
    await command('jumpToNextSnippetPlaceholder');
    await command('jumpToNextSnippetPlaceholder');
    assert.equal(editor.document.getText(editor.selection), 'int');
    await command('type', { text: type });
  }
  await command('leaveSnippet');
  const text = editor.document.getText();
  if (pair) {
    assert.ok(text.includes('loop sku, entry in counts'), text);
    assert.ok(text.includes('print(sku, entry)'), text);
  } else if (prefix === 'grdict') {
    assert.ok(text.includes('loop id in ["泵😀", "B", "泵😀"] {'), text);
    assert.ok(text.includes('totals[id] = dict.get_or(totals, id, 0) + 1'), text);
    assert.ok(text.includes('loop id, qty in totals'), text);
    assert.ok(text.includes('print(id, qty)'), text);
  } else if (loop) {
    assert.ok(text.includes('loop idx, entry in [10, 20]'), text);
    assert.ok(text.includes('print(idx, entry)'), text);
  } else if (prefix === 'grdefault') {
    assert.ok(text.includes('fallback: ' + type + '): result[' + type + ', string]'), text);
    assert.ok(text.includes('json.get_' + type + '_or(row, "quantity", fallback)'), text);
  } else if (prefix === 'grfield') {
    assert.ok(text.includes('result[' + type + ', string]'), text);
    assert.ok(text.includes('json.get_' + type + '(row, "id")'), text);
  } else if (prefix === 'grcolumn') {
    assert.ok(text.includes('result[[' + type + '], string]'), text);
    assert.ok(text.includes('json.as_' + type + 's(values)'), text);
  } else if (prefix === 'grrow') {
    assert.ok(text.includes('readRows(doc): result[[Sensor], string]'), text);
    assert.ok(text.includes('rows[] = Sensor('), text);
  }
  assert.ok(await editor.document.save());
  const result = execFileSync(process.env.GORAC, ['run', file], { cwd: root, encoding: 'utf8', timeout: 20000 });
  assert.equal(result.trim(), expected, name);
  await command('workbench.action.closeActiveEditor');
};

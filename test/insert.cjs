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
  fs.writeFileSync(file, '\n' + after);
  const editor = await vscode.window.showTextDocument(vscode.Uri.file(file));
  editor.selection = new vscode.Selection(0, 0, 0, 0);
  await command('editor.action.insertSnippet', { langId: 'gora', name });
  if (prefix === 'grrow') {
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
  if (prefix === 'grfield') {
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

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const prelude = `import lib "pkg/demo"

record(name) => {
    write_file(name, lib.greeting()) ? {
        ok(done) => ret true
        err(reason) => ret false
    }
}

`;

exports.setup = (workspace, mode) => {
  const dir = path.join(workspace, 'demo', 'tests');
  fs.writeFileSync(path.join(dir, '选择 & run_test.gr'), prelude +
    'test_pick() => record("picked.txt")\n' +
    'test_pick_extra() => record("extra.txt")\n');
  fs.writeFileSync(path.join(dir, 'other_test.gr'), prelude + 'test_pick() => record("other.txt")\n');
  if (mode === 'test-control') {
    fs.writeFileSync(path.join(dir, 'slow_test.gr'), 'import time "std/time"\n' + prelude + `
test_slow() => {
    let started = record("started.txt")
    let slept = time.sleep_ms(3000)
    ret record("late.txt")
}
test_after() => record("after.txt")
`);
  }
  if (mode === 'multi-root') {
    fs.writeFileSync(path.join(dir, 'broken_test.gr'), 'test_invalid(x)=>true');
    for (const name of ['.gora', 'vendor', 'dist', 'node_modules']) {
      const excluded = path.join(workspace, 'demo', name);
      fs.mkdirSync(excluded, { recursive: true });
      fs.writeFileSync(path.join(excluded, 'trap_test.gr'), prelude + 'test_skip()=>record("trap.txt")');
    }
  }
};

exports.verify = async (root, mode, until) => {
  const vscode = require('vscode');
  const dir = path.join(root, 'demo');
  const file = vscode.Uri.file(path.join(dir, 'tests', '选择 & run_test.gr'));
  const command = vscode.commands.executeCommand;
  const exists = key => fs.existsSync(path.join(dir, key + '.txt'));
  function clear(...keys) {
    for (const key of keys) {
      const marker = path.join(dir, key + '.txt');
      assert.equal(fs.readFileSync(marker, 'utf8'), 'Hello, demo!');
      fs.unlinkSync(marker);
    }
  }
  await command('workbench.action.closeAllEditors');
  assert.equal(vscode.window.activeTextEditor, undefined);
  if (mode === 'multi-root') {
    await until(() => vscode.extensions.getExtension('goralang.gora-vscode').isActive);
  }
  await wait(350);
  assert.ok(!exists('picked') && !exists('extra') && !exists('other'), 'discovery must not run tests');
  if (mode === 'test-file') {
    await command('gora.runTestFile', file);
    await until(() => exists('picked') && exists('extra'));
    clear('picked', 'extra');
    assert.ok(!exists('other'), 'right click must target just one file');
    const editor = await vscode.window.showTextDocument(file);
    assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// unsaved\n')));
    await command('gora.runTestFile', file);
    await wait(400);
    assert.ok(editor.document.isDirty && !exists('picked') && !exists('extra'));
    return;
  }
  await command('gora.refreshTests');
  if (mode === 'test-control') {
    const slow = vscode.Uri.file(path.join(dir, 'tests', 'slow_test.gr'));
    const editor = await vscode.window.showTextDocument(slow);
    const config = vscode.workspace.getConfiguration('gora');
    await config.update('testTimeout', 800, vscode.ConfigurationTarget.Global);
    await command('gora.runTestFile', slow);
    await until(() => exists('after'));
    clear('started', 'after');
    assert.ok(!exists('late'), 'timeout must stop just the slow case');
    await config.update('testTimeout', 0, vscode.ConfigurationTarget.Global);
    const pos = editor.document.positionAt(editor.document.getText().indexOf('test_slow') + 2);
    editor.selection = new vscode.Selection(pos, pos);
    const running = command('testing.runAtCursor');
    await until(() => exists('started'));
    await command('testing.cancelRun');
    await running;
    clear('started');
    await wait(3200);
    assert.ok(!exists('late') && !exists('after'), 'user cancellation must stop the test process');
    await command('gora.runTestFile', file);
    await until(() => exists('picked') && exists('extra'));
    clear('picked', 'extra');
    return;
  }
  if (mode === 'multi-root') {
    assert.equal(vscode.workspace.workspaceFolders.length, 2);
    const other = path.join(vscode.workspace.workspaceFolders[1].uri.fsPath, 'demo');
    await command('gora.runTestFile', vscode.Uri.file(path.join(other, 'tests', 'other_test.gr')));
    const marker = path.join(other, 'other.txt');
    await until(() => fs.existsSync(marker));
    assert.ok(!exists('other'));
    fs.unlinkSync(marker);
    await command('testing.runAll');
    for (const cwd of [dir, other]) {
      await until(() => ['picked', 'extra', 'other'].every(name => fs.existsSync(path.join(cwd, name + '.txt'))));
    }
    await wait(450);
    assert.ok(!exists('trap') && !fs.existsSync(path.join(other, 'trap.txt')));
    // Repair an invalid file without opening it. A watcher must replace the error item.
    fs.writeFileSync(path.join(dir, 'tests', 'broken_test.gr'), prelude + 'test_fixed()=>record("fixed.txt")');
    await wait(800);
    await command('testing.runAll');
    await until(() => exists('fixed'));
    clear('fixed');
    return;
  }
  const editor = await vscode.window.showTextDocument(file);
  async function atCursor(name, action, proof) {
    const offset = editor.document.getText().indexOf(name + '()');
    assert.ok(offset >= 0, name);
    const pos = editor.document.positionAt(offset + 2);
    editor.selection = new vscode.Selection(pos, pos);
    await vscode.window.showTextDocument(editor.document);
    await wait(250);
    await command(action);
    await until(() => exists(proof));
    await wait(300);
    clear(proof);
    assert.ok(!exists('other') && !exists('extra') && !exists('picked'));
  }
  await atCursor('test_pick', 'testing.runAtCursor', 'picked');
  await atCursor('test_pick_extra', 'testing.coverageAtCursor', 'extra');
  // Save an additional case and wait for the editor's file watcher, without manual refresh.
  assert.ok(await editor.edit(edit => edit.insert(editor.document.positionAt(editor.document.getText().length),
    'test_after_save() => record("saved.txt")\n')));
  assert.ok(await editor.document.save());
  await wait(850);
  await atCursor('test_after_save', 'testing.runAtCursor', 'saved');
  await command('testing.runCurrentFile');
  await until(() => exists('picked') && exists('extra') && exists('saved'));
  clear('picked', 'extra', 'saved');
  assert.ok(!exists('other'));
};

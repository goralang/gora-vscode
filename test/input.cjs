const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const command = vscode.commands.executeCommand;

exports.verify = async (root, until) => {
  const dir = path.join(root, '采样 files');
  fs.mkdirSync(dir);
  const source = vscode.Uri.file(path.join(dir, 'a & b.gr'));
  const input = vscode.Uri.file(path.join(dir, 'zz & 读数 (1).json'));
  const proof = path.join(dir, 'argument.txt');
  fs.writeFileSync(input.fsPath, '{"ids":[42]}');
  fs.writeFileSync(source.fsPath, [
    'main() => {',
    '    if len(args()) != 1 { exit(2) }',
    '    write_file("argument.txt", args()[0]) ? {',
    '        ok(done) => { print("done") }',
    '        err(reason) => { exit(1) }',
    '    }',
    '}'
  ].join('\n'));
  const ended = [];
  const sub = vscode.tasks.onDidEndTaskProcess(event => {
    if (event.execution.task.definition.type === 'gora') ended.push(event);
  });

  // Use VS Code's built-in file dialog in this isolated profile. The input
  // sorts last and the configured project entry is deliberately invalid.
  async function pick(target, cancel = false) {
    const pending = command('gora.runFileWithInput', target);
    await wait(500);
    if (cancel) await command('workbench.action.closeQuickOpen');
    else {
      await command('quickInput.last');
      await command('quickInput.accept');
    }
    await pending;
  }
  async function noTask() {
    await wait(250);
    assert.equal(ended.length, 0);
    assert.ok(!fs.existsSync(proof));
    assert.ok(!vscode.tasks.taskExecutions.some(e => e.task.definition.type === 'gora'));
  }
  const again = 'gora.runFileWithLastInput';
  const fromInput = 'gora.runFromInput';
  const open = 'gora.openLastInput';
  const forget = 'gora.forgetLastInput';
  async function checkOpen(target, expected) {
    await command(open, target);
    await until(() => vscode.window.activeTextEditor?.document.uri.toString() === expected.toString());
    await noTask();
  }
  async function checkRun(target, repeat = false, expected = input, sourceFile = source) {
    if (repeat) await command(again, target);
    else await pick(target);
    await expectRun(repeat, expected, sourceFile);
  }
  async function expectRun(repeat, expected = input, sourceFile = source) {
    const result = await until(() => ended.shift());
    assert.equal(result.exitCode, 0);
    const task = result.execution.task;
    assert.equal(task.definition.command, repeat ? 'runFileWithLastInput' : 'runFileWithInput');
    assert.deepEqual(task.execution.args, ['run', sourceFile.fsPath, '--', expected.fsPath]);
    const saved = path.join(path.dirname(sourceFile.fsPath), 'argument.txt');
    assert.equal(fs.readFileSync(saved, 'utf8'), expected.fsPath);
    fs.unlinkSync(saved);
  }
  try {
    await vscode.extensions.getExtension('goralang.gora-vscode').activate();
    await command('workbench.action.closeAllEditors');
    assert.equal(vscode.window.activeTextEditor, undefined);
    await pick(source, true);
    await command(again, source);
    await noTask();
    await checkRun(source);
    await pick(source, true);
    await checkRun(source, true);
    // A second source with the same basename must have its own selection.
    const otherDir = path.join(root, 'another project');
    fs.mkdirSync(otherDir);
    const second = vscode.Uri.file(path.join(otherDir, path.basename(source.fsPath)));
    const secondInput = vscode.Uri.file(path.join(otherDir, 'zz other.json'));
    fs.copyFileSync(source.fsPath, second.fsPath);
    fs.writeFileSync(secondInput.fsPath, '[]');
    await command(again, second);
    await noTask();
    await checkRun(second, false, secondInput, second);
    await checkRun(source, true);
    await checkRun(second, true, secondInput, second);
    // The explicit URI wins over the active editor, including a different
    // source with the same basename. Opening or forgetting never runs it.
    await vscode.window.showTextDocument(second);
    await command(fromInput, input);
    await noTask();
    await checkOpen(source, input);
    await command(fromInput, secondInput);
    await noTask();
    await command(fromInput);
    await expectRun(true);

    // Two programs can share this input. Never choose one on cancellation,
    // or follow a record removed while the quick pick is still open.
    const shared = vscode.Uri.file(path.join(dir, 'another.gr'));
    fs.copyFileSync(source.fsPath, shared.fsPath);
    await checkRun(shared, false, input, shared);
    await checkOpen(shared, input);
    for (const action of ['cancel', 'accept', 'stale']) {
      const pending = command(fromInput, input);
      await wait(450);
      if (action === 'cancel') await command('workbench.action.closeQuickOpen');
      else {
        await command('quickInput.last');
        if (action === 'stale') await command(forget, shared);
        await command('quickInput.accept');
      }
      await pending;
      if (action === 'accept') await expectRun(true, input, shared);
      else await noTask();
    }
    await command(fromInput, input);
    await expectRun(true);
    await command(forget, source);
    await command(fromInput);
    await command(again, source);
    await noTask();
    assert.equal(fs.readFileSync(input.fsPath, 'utf8'), '{"ids":[42]}');
    await checkOpen(second, secondInput);
    await checkRun(second, true, secondInput, second);
    await command('workbench.action.closeAllEditors');
    await checkRun(source);
    // Invalidate an entire folder on a workspace rename, even if it returns.
    const moved = vscode.Uri.file(otherDir + ' moved');
    for (const [from, to] of [[vscode.Uri.file(otherDir), moved], [moved, vscode.Uri.file(otherDir)]]) {
      const edit = new vscode.WorkspaceEdit();
      edit.renameFile(from, to);
      assert.ok(await vscode.workspace.applyEdit(edit));
    }
    await command(again, second);
    await noTask();
    const data = await vscode.window.showTextDocument(input);
    assert.ok(await data.edit(edit => edit.insert(new vscode.Position(0, 0), ' ')));
    await checkOpen(source, input);
    assert.equal(data.document.getText(), ' {"ids":[42]}');
    await command(fromInput);
    await pick(source);
    await command(again, source);
    await noTask();
    assert.ok(data.document.isDirty);
    assert.equal(fs.readFileSync(input.fsPath, 'utf8'), '{"ids":[42]}');
    await command('workbench.action.revertAndCloseActiveEditor');
    await vscode.window.showTextDocument(source);
    await checkOpen(undefined, input);
    await vscode.window.showTextDocument(source);
    await command(forget);
    await command(again);
    await noTask();
    await checkRun();
    await checkRun(undefined, true);
    await checkRun();
    const next = vscode.Uri.file(path.join(dir, 'zzz 第二份.json'));
    fs.writeFileSync(next.fsPath, '[]');
    await checkRun(source, false, next);
    await checkRun(undefined, true, next);
    await checkOpen(source, next);
    await command('workbench.action.closeActiveEditor');
    await vscode.window.showTextDocument(source);
    fs.unlinkSync(next.fsPath);
    await command(open, source);
    assert.equal(vscode.window.activeTextEditor.document.uri.toString(), source.toString());
    await noTask();
    // A missing path is forgotten, even if another file later reuses the name.
    fs.writeFileSync(next.fsPath, '{}');
    await command(again, source);
    await noTask();
    fs.unlinkSync(next.fsPath);
    await checkRun(source);
    // Even a process task expands VS Code variables in names. Reject these
    // paths before starting either kind of file run.
    const variable = path.join(dir, 'zzz ${workspaceFolder}.json');
    fs.copyFileSync(input.fsPath, variable);
    await pick(source);
    await noTask();
    await checkRun(source, true);
    const other = path.join(dir, '${workspaceFolder}.gr');
    fs.copyFileSync(source.fsPath, other);
    await command('gora.runFile', vscode.Uri.file(other));
    await noTask();
    const editor = await vscode.window.showTextDocument(source);
    assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// unsaved\n')));
    await command('gora.runFileWithInput', source);
    await command(again, source);
    await noTask();
    assert.ok(editor.document.isDirty);
    await checkOpen(source, input);
    assert.ok(editor.document.isDirty);
    await command(fromInput, input);
    await noTask();
    console.log('Verified active input reruns, shared selections, picker cancellation, stale and dirty files');
    console.log('Verified open and forget per source without starting a task, saving or deleting input');
    console.log('Verified last input per source, cancellation, replacement, renames, missing and dirty paths');
  } finally {
    sub.dispose();
  }
};

exports.correctInput = async (dir, until, fromInput = false) => {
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
    if (fromInput) await command('gora.runFromInput', chosen);
    else await command('gora.runFileWithLastInput', source);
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
};

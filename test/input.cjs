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
  async function checkRun(target) {
    await pick(target);
    const result = await until(() => ended.shift());
    assert.equal(result.exitCode, 0);
    const task = result.execution.task;
    assert.equal(task.definition.command, 'runFileWithInput');
    assert.deepEqual(task.execution.args, ['run', source.fsPath, '--', input.fsPath]);
    assert.equal(fs.readFileSync(proof, 'utf8'), input.fsPath);
    fs.unlinkSync(proof);
  }
  try {
    await vscode.extensions.getExtension('goralang.gora-vscode').activate();
    await command('workbench.action.closeAllEditors');
    assert.equal(vscode.window.activeTextEditor, undefined);
    await pick(source, true);
    await noTask();
    await checkRun(source);
    const data = await vscode.window.showTextDocument(input);
    assert.ok(await data.edit(edit => edit.insert(new vscode.Position(0, 0), ' ')));
    await pick(source);
    await noTask();
    assert.ok(data.document.isDirty);
    assert.equal(fs.readFileSync(input.fsPath, 'utf8'), '{"ids":[42]}');
    await command('workbench.action.revertAndCloseActiveEditor');
    const editor = await vscode.window.showTextDocument(source);
    await checkRun();
    // Even a process task expands VS Code variables in names. Reject these
    // paths before starting either kind of file run.
    const variable = path.join(dir, 'zzz ${workspaceFolder}.json');
    fs.renameSync(input.fsPath, variable);
    await pick(source);
    await noTask();
    const other = path.join(dir, '${workspaceFolder}.gr');
    fs.copyFileSync(source.fsPath, other);
    await command('gora.runFile', vscode.Uri.file(other));
    await noTask();
    assert.ok(await editor.edit(edit => edit.insert(new vscode.Position(0, 0), '// unsaved\n')));
    await command('gora.runFileWithInput', source);
    await noTask();
    assert.ok(editor.document.isDirty);
  } finally {
    sub.dispose();
  }
};

import * as vscode from 'vscode';
import { basename, dirname, isAbsolute, relative } from 'node:path';
import type { LanguageClient } from 'vscode-languageclient/node';
import * as gorac from './gorac';
import { dirty, TestExplorer } from './testing';
import { discoverable } from './testFiles';

const selector = { language: 'gora', scheme: 'file' };
let explorer: TestExplorer | undefined;
let client: LanguageClient | undefined;
let providers: vscode.Disposable | undefined;
let queue = Promise.resolve();
let disposed = false;

function config(uri?: vscode.Uri) {
  return vscode.workspace.getConfiguration('gora', uri);
}

function compiler() {
  const exe = config().get<string>('compilerPath', 'gorac');
  if (!isAbsolute(exe) && !/^[\w.-]+$/.test(exe)) {
    throw new Error('Set gora.compilerPath to an absolute path or an executable on PATH.');
  }
  return exe;
}

function entry(doc: vscode.TextDocument) {
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  return gorac.entryFile(doc.fileName, folder?.uri.fsPath, config(doc.uri).get('entry', ''));
}

function report(error: unknown) {
  const failure = error as NodeJS.ErrnoException;
  const message = failure.code === 'ENOENT' && failure.syscall?.startsWith('spawn')
    ? 'Cannot find gorac. Install the SDK or set gora.compilerPath to the executable.'
    : error instanceof Error ? error.message : String(error);
  void vscode.window.showErrorMessage('Gora: ' + message);
}

function active() {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || !vscode.languages.match(selector, doc)) throw new Error('Open a local Gora file first.');
  return doc;
}

function savedEntry(doc: vscode.TextDocument) {
  const file = entry(doc);
  if (doc.isDirty || vscode.workspace.textDocuments.some(d => d.fileName === file && d.isDirty)) {
    throw new Error('Save your changes before invoking gorac.');
  }
  return file;
}

function checkSaved(cwd: string, uri: vscode.Uri, input?: vscode.Uri) {
  const zh = vscode.env.language.startsWith('zh');
  if (dirty(cwd) || vscode.workspace.textDocuments.some(d => d.fileName === uri.fsPath && d.isDirty)) {
    throw new Error(zh ? '请先保存修改过的 Gora 文件。' : 'Save the modified Gora files before running a task.');
  }
  if (input && vscode.workspace.textDocuments.some(d =>
    d.isDirty && d.uri.scheme === 'file' && !relative(d.fileName, input.fsPath))) {
    throw new Error(zh ? '请先保存输入文件。' : 'Save the input file before running.');
  }
}

async function pickInput(source: vscode.Uri) {
  checkSaved(dirname(source.fsPath), source);
  const zh = vscode.env.language.startsWith('zh');
  const name = basename(source.fsPath);
  const choice = await vscode.window.showOpenDialog({
    title: zh ? `选择传给 ${name} 的输入文件` : `Choose the input file for ${name}`,
    openLabel: zh ? '运行' : 'Run',
    defaultUri: vscode.Uri.joinPath(source, '..'),
    canSelectFiles: true, canSelectFolders: false, canSelectMany: false
  });
  if (!choice?.length) return;
  if (choice[0].scheme !== 'file') throw new Error(zh ? '请选择本地输入文件。' : 'Select a local input file.');
  return choice[0];
}

// Keep only the last selection per source in this extension host. Menus need
// the source paths, never the chosen input paths or contents.
const inputs = new Map<string, vscode.Uri>();

function currentSources(resource?: vscode.Uri) {
  const uri = vscode.window.activeTextEditor?.document.uri;
  if (uri?.scheme !== 'file' || (resource && (resource.scheme !== 'file' || relative(resource.fsPath, uri.fsPath)))) {
    return [];
  }
  return gorac.sourcesForInput(inputs, uri.fsPath);
}

function updateActiveInput() {
  return vscode.commands.executeCommand('setContext', 'gora.activeInput', currentSources().length > 0);
}

function updateInputMenus() {
  return Promise.all([
    vscode.commands.executeCommand('setContext', 'gora.inputSources', [...inputs.keys()]),
    updateActiveInput()
  ]);
}

function forgetInputs(files: readonly vscode.Uri[]) {
  if (!inputs.size) return;
  const paths = files.filter(f => f.scheme === 'file').map(f => f.fsPath);
  const size = inputs.size;
  for (const [source, input] of inputs) {
    if (paths.some(path => gorac.within(path, source) || gorac.within(path, input.fsPath))) inputs.delete(source);
  }
  if (inputs.size !== size) void updateInputMenus();
}

function missingInput() {
  return new Error(vscode.env.language.startsWith('zh')
    ? '上次运行使用的文件不可用，请重新选择输入文件。'
    : 'The previous files are unavailable. Choose an input file to run this Gora file.');
}

async function forgetLastInput(resource?: vscode.Uri) {
  const uri = resource ?? active().uri;
  if (uri.scheme !== 'file' || !inputs.delete(uri.fsPath)) return;
  await updateInputMenus();
  const name = basename(uri.fsPath);
  vscode.window.setStatusBarMessage(vscode.env.language.startsWith('zh')
    ? `已清除 ${name} 的输入文件记录。` : `Cleared the input selection for ${name}.`, 3000);
}

// Resolve both files before opening or rerunning. The invocation helper
// checks the paths without starting the compiler or a VS Code task.
async function lastRun(uri: vscode.Uri) {
  const input = uri.scheme === 'file' && inputs.get(uri.fsPath);
  if (!input) throw missingInput();
  try {
    const run = await gorac.invocation('runFileWithInput', uri.fsPath, undefined, '', input.fsPath);
    if (inputs.get(uri.fsPath) === input) return { ...run, input };
  } catch {
    // A rename outside the editor can invalidate either path. Preserve a
    // newer selection made while the file checks were outstanding.
    if (inputs.get(uri.fsPath) !== input) return;
    inputs.delete(uri.fsPath);
    await updateInputMenus();
    throw missingInput();
  }
}

async function openLastInput(resource?: vscode.Uri) {
  const previous = await lastRun(resource ?? active().uri);
  if (previous) await vscode.commands.executeCommand('vscode.open', previous.input, { preview: false });
}

async function runFromInput(resource?: vscode.Uri) {
  const matches = currentSources(resource);
  if (!matches.length) return;
  const choice = matches.length === 1 ? matches[0] : await vscode.window.showQuickPick(
    matches.map(m => ({ ...m, label: basename(m.source), description: dirname(m.source) })),
    {
      placeHolder: vscode.env.language.startsWith('zh') ? '选择要运行的 Gora 源码' : 'Select a Gora source file to run',
      matchOnDescription: true
    }
  );
  // The active editor, a folder or the source's input may have changed while
  // choosing. Never follow a stale action to another file.
  if (!choice || !currentSources(resource).some(m => m.source === choice.source && m.input === choice.input)) return;
  await task('runFileWithLastInput', vscode.Uri.file(choice.source));
}

async function task(requested: gorac.Action | 'runFileWithLastInput', resource?: vscode.Uri) {
  // Explorer and tab menus can target a file other than the active editor.
  const uri = resource ?? active().uri;
  if (uri.scheme !== 'file') throw new Error('Select a local Gora file to run.');
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  const repeat = requested === 'runFileWithLastInput';
  const command = repeat ? 'runFileWithInput' : requested;
  const previous = repeat ? await lastRun(uri) : undefined;
  if (repeat && !previous) return;
  const input = previous?.input ?? (command === 'runFileWithInput' ? await pickInput(uri) : undefined);
  if (command === 'runFileWithInput' && !input) return;
  const { cwd, args } = previous ?? await gorac.invocation(command, uri.fsPath, folder?.uri.fsPath,
    config(uri).get('entry', ''), input?.fsPath);
  // The picker may stay open while either the source or the input changes.
  checkSaved(cwd, uri, input);
  if (command === 'runTestFile' && folder && explorer && discoverable(folder.uri.fsPath, uri.fsPath)) {
    return explorer.runFile(uri);
  }
  // VS Code substitutes task variables even in ProcessExecution. A path picked
  // from disk must never become a different filename or a command variable.
  const executable = compiler();
  if ([executable, cwd, ...args].some(value => /\$\{[^}]*\}/.test(value))) {
    throw new Error(vscode.env.language.startsWith('zh')
      ? 'VS Code 会替换任务路径中的 ${…}。请重命名文件或目录，或直接在终端运行 gorac。'
      : 'VS Code expands ${…} in task paths. Rename the file or folder, or run gorac in a terminal.');
  }
  const execution = new vscode.ProcessExecution(executable, args, { cwd });
  const single = command === 'runFile' || command === 'runFileWithInput' || command === 'runTestFile';
  const definition = { type: 'gora', command: requested, cwd };
  const label = single ? args[0] + ' ' + basename(uri.fsPath) : command;
  const task = new vscode.Task(
    single ? { ...definition, file: uri.fsPath, ...(input && { input: input.fsPath }) } : definition,
    folder ?? vscode.TaskScope.Global, input ? `${label} -- ${basename(input.fsPath)}` : label,
    'Gora', execution
  );
  if (command === 'runTestFile' || command === 'test' || command === 'coverage' || command === 'workTest') task.group = vscode.TaskGroup.Test;
  await vscode.tasks.executeTask(task);
  if (input && !repeat) {
    inputs.set(uri.fsPath, input);
    await updateInputMenus();
  }
}

function cli(json: boolean) {
  const problems = vscode.languages.createDiagnosticCollection('gorac');
  let pending: AbortController | undefined;
  function clear() {
    pending?.abort();
    problems.clear();
  }

  async function check(doc: vscode.TextDocument, manual: boolean) {
    clear();
    const request = pending = new AbortController();
    try {
      const file = savedEntry(doc);
      const issue = await gorac.check(compiler(), file, config(doc.uri).get('warnTypes', false),
        vscode.env.language.startsWith('zh'), request.signal, json);
      if (request.signal.aborted) return;
      if (!issue) {
        if (manual) vscode.window.setStatusBarMessage('Gora: check passed', 3000);
        return;
      }
      const target = await vscode.workspace.openTextDocument(vscode.Uri.file(issue.file));
      if (request.signal.aborted || target.isDirty) return;
      const [start, end] = issue.utf16 ?? gorac.columns(target.lineAt(issue.line).text, issue.column);
      const severity = issue.code.startsWith('W') ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
      const item = new vscode.Diagnostic(new vscode.Range(issue.line, start, issue.line, end), issue.message, severity);
      item.source = 'gorac';
      item.code = issue.code;
      problems.set(target.uri, [item]);
    } catch (error) {
      if (!request.signal.aborted) report(error);
    }
  }

  return vscode.Disposable.from(
    problems, new vscode.Disposable(() => pending?.abort()),
    vscode.commands.registerCommand('gora.check', () => check(active(), true)),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length && (vscode.languages.match(selector, document) || problems.has(document.uri))) clear();
    }),
    vscode.workspace.onDidSaveTextDocument(doc => {
      if (vscode.languages.match(selector, doc) && config(doc.uri).get('entry')) void check(doc, false);
    }),
    vscode.languages.registerDocumentFormattingEditProvider(selector, {
      async provideDocumentFormattingEdits(doc, _, token) {
        const version = doc.version;
        const input = doc.getText();
        const request = new AbortController();
        const cancel = token.onCancellationRequested(() => request.abort());
        try {
          const output = await gorac.format(compiler(), input, request.signal);
          if (token.isCancellationRequested || doc.version !== version || input === output) return [];
          return [vscode.TextEdit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(input.length)), output)];
        } catch (error) {
          if (!token.isCancellationRequested) report(error);
          return [];
        } finally {
          cancel.dispose();
        }
      }
    })
  );
}

function stopTests() {
  explorer?.dispose();
  explorer = undefined;
}

async function stop() {
  const previous = client;
  client = undefined;
  providers?.dispose();
  providers = undefined;
  // A failed spawn has no connection. Calling shutdown in StartFailed rejects
  // and would skip the CLI fallback entirely.
  if (previous?.isRunning()) await previous.dispose().catch(report);
}

async function connect(status: vscode.LanguageStatusItem) {
  status.busy = true;
  status.text = 'Gora: Starting';
  status.detail = undefined;
  status.severity = vscode.LanguageStatusSeverity.Information;
  stopTests();
  await stop();
  await vscode.commands.executeCommand('setContext', 'gora.lsp', false);
  if (disposed) return;
  let version = '';
  try {
    const auto = config().get('languageServer') !== 'cli';
    const external = config().get<string>('serverPath', '');
    try {
      version = await gorac.version(compiler());
    } catch (error) {
      if (auto && !external) throw error;
    }
    if (disposed) return;
    if (gorac.reports(version) && config().get('testExplorer', true)) {
      explorer = new TestExplorer(compiler(), report);
    }
    if (auto) {
      if (external && !isAbsolute(external)) throw new Error('gora.serverPath must be an absolute path.');
      const command = external || compiler();
      status.detail = external || version;
      if (external || gorac.nativeServer(version)) {
        const args = external ? config().get<string[]>('serverArgs', []) :
          [vscode.env.language.startsWith('zh') ? '--lang=zh' : '--lang=en', 'lsp', '--stdio'];
        if (!external && config().get<boolean>('warnTypes')) args.push('--warn-types');
        const { LanguageClient } = await import('vscode-languageclient/node');
        if (disposed) return;
        // Only the native service expects our project and dependency notifications.
        const watcher = external ? undefined :
          vscode.workspace.createFileSystemWatcher('**/{*.gr,gora.toml,gora.lock,gora.work}');
        providers = watcher;
        client = new LanguageClient('gora', 'Gora', {
          command, args, options: { shell: false }
        }, {
          documentSelector: [selector],
          synchronize: { fileEvents: watcher },
          initializationFailedHandler: () => false
        });
        await client.start();
        await vscode.commands.executeCommand('setContext', 'gora.lsp', true);
        status.text = external ? 'Gora: External LSP' : 'Gora: Native LSP';
        return;
      }
    }
  } catch (error) {
    await stop();
    if (disposed) return;
    status.severity = vscode.LanguageStatusSeverity.Warning;
    status.detail = error instanceof Error ? error.message : String(error);
    void vscode.window.showWarningMessage(
      'Gora: Language service unavailable. Using CLI mode. Check compiler and server paths.',
      'Settings'
    ).then(choice => {
      if (choice) void vscode.commands.executeCommand('workbench.action.openSettings', '@ext:goralang.gora-vscode');
    });
  } finally {
    status.busy = false;
  }
  if (!disposed) {
    providers = cli(gorac.reports(version));
    status.text = 'Gora: CLI';
    status.detail ??= version || undefined;
  }
}

export async function activate(context: vscode.ExtensionContext) {
  if (!vscode.workspace.isTrusted) return;
  const status = vscode.languages.createLanguageStatusItem('gora.service', selector);
  status.name = 'Gora';
  status.command = { command: 'gora.restartLanguageServer', title: 'Restart Language Server' };
  // Serialize changes so that two clients never publish diagnostics for the same buffer.
  const restart = () => queue = queue.then(() => connect(status)).catch(report);
  const settings = ['compilerPath', 'languageServer', 'serverPath', 'serverArgs', 'warnTypes', 'testExplorer'];
  context.subscriptions.push(status,
    vscode.window.onDidChangeActiveTextEditor(() => { if (inputs.size) void updateActiveInput(); }),
    vscode.workspace.onDidDeleteFiles(event => forgetInputs(event.files)),
    vscode.workspace.onDidRenameFiles(event => forgetInputs(event.files.flatMap(f => [f.oldUri, f.newUri]))),
    vscode.workspace.onDidChangeWorkspaceFolders(event => forgetInputs(event.removed.map(f => f.uri))),
    vscode.commands.registerCommand('gora.restartLanguageServer', restart),
    vscode.commands.registerCommand('gora.runFile', (uri?: vscode.Uri) => task('runFile', uri).catch(report)),
    vscode.commands.registerCommand('gora.runFileWithInput', (uri?: vscode.Uri) => task('runFileWithInput', uri).catch(report)),
    vscode.commands.registerCommand('gora.runFileWithLastInput', (uri?: vscode.Uri) => task('runFileWithLastInput', uri).catch(report)),
    vscode.commands.registerCommand('gora.openLastInput', (uri?: vscode.Uri) => openLastInput(uri).catch(report)),
    vscode.commands.registerCommand('gora.runFromInput', (uri?: vscode.Uri) => runFromInput(uri).catch(report)),
    vscode.commands.registerCommand('gora.forgetLastInput', (uri?: vscode.Uri) => forgetLastInput(uri).catch(report)),
    vscode.commands.registerCommand('gora.runTestFile', (uri?: vscode.Uri) => task('runTestFile', uri).catch(report)),
    vscode.commands.registerCommand('gora.refreshTests', async () => {
      await queue;
      if (explorer) return explorer.refresh().catch(report);
      void vscode.window.showInformationMessage(vscode.env.language.startsWith('zh') ?
        '请启用 gora.testExplorer 并使用 Gora 2.5 或更高版本。' :
        'Enable gora.testExplorer and use Gora 2.5 or newer.');
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (settings.some(key => event.affectsConfiguration('gora.' + key))) void restart();
    }));
  for (const action of ['run', 'dev', 'test', 'coverage', 'workCheck', 'workTest'] as const) {
    context.subscriptions.push(vscode.commands.registerCommand('gora.' + action, () => task(action).catch(report)));
  }
  await updateInputMenus();
  await restart();
}

export async function deactivate() {
  disposed = true;
  inputs.clear();
  await queue;
  stopTests();
  await stop();
}

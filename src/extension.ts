import * as vscode from 'vscode';
import { dirname, isAbsolute } from 'node:path';
import type { LanguageClient } from 'vscode-languageclient/node';
import * as gorac from './gorac';

const selector = { language: 'gora', scheme: 'file' };
let client: LanguageClient | undefined;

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
  const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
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

async function task(command: 'run' | 'dev') {
  const doc = active();
  const file = savedEntry(doc);
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  const execution = new vscode.ProcessExecution(compiler(), [command, file], {
    cwd: folder?.uri.fsPath ?? dirname(file)
  });
  await vscode.tasks.executeTask(new vscode.Task(
    { type: 'gora', command, file }, folder ?? vscode.TaskScope.Global, command, 'Gora', execution
  ));
}

function cli(context: vscode.ExtensionContext) {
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
        vscode.env.language.startsWith('zh'), request.signal);
      if (request.signal.aborted) return;
      if (!issue) {
        if (manual) vscode.window.setStatusBarMessage('Gora: check passed', 3000);
        return;
      }
      const target = await vscode.workspace.openTextDocument(vscode.Uri.file(issue.file));
      if (request.signal.aborted || target.isDirty) return;
      const [start, end] = gorac.columns(target.lineAt(issue.line).text, issue.column);
      const severity = issue.code.startsWith('W') ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error;
      const item = new vscode.Diagnostic(new vscode.Range(issue.line, start, issue.line, end), issue.message, severity);
      item.source = 'gorac';
      item.code = issue.code;
      problems.set(target.uri, [item]);
    } catch (error) {
      if (!request.signal.aborted) report(error);
    }
  }

  context.subscriptions.push(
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

export async function activate(context: vscode.ExtensionContext) {
  if (!vscode.workspace.isTrusted) return;
  for (const command of ['run', 'dev'] as const) {
    context.subscriptions.push(vscode.commands.registerCommand('gora.' + command, () => task(command).catch(report)));
  }
  const command = config().get<string>('serverPath', '');
  if (!command) return cli(context);
  if (!isAbsolute(command)) throw new Error('gora.serverPath must be an absolute path.');
  await vscode.commands.executeCommand('setContext', 'gora.lsp', true);
  const { LanguageClient } = await import('vscode-languageclient/node');
  // The server advertises its own capabilities. Do not also register CLI providers.
  client = new LanguageClient('gora', 'Gora', {
    command, args: config().get<string[]>('serverArgs', []), options: { shell: false }
  }, { documentSelector: [selector] });
  await client.start();
}

export async function deactivate() {
  await client?.dispose();
}

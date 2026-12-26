import * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { testDirectory, within } from './gorac';
import { coverageLines, mergeTrace, Trace } from './reports';
import { discoverable, Group, nameStart, regularFile, selection, stamp } from './testFiles';
import { testFile } from './testProcess';

const zh = vscode.env.language.startsWith('zh');
const text = (en: string, cn: string) => zh ? cn : en;
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const types = vscode.TestRunProfileKind;

export function dirty(root: string) {
  return vscode.workspace.textDocuments.some(doc => doc.isDirty && doc.uri.scheme === 'file' &&
    within(root, doc.fileName) && /(?:\.gr|[\\/]gora\.(?:toml|lock|work))$/i.test(doc.fileName));
}

function folderFor(uri: vscode.Uri) {
  if (uri.scheme === 'file') return vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
}

function located(test: vscode.TestItem, description: string) {
  const m = new vscode.TestMessage(description);
  if (test.uri && test.range) m.location = new vscode.Location(test.uri, test.range);
  return m;
}

export class TestExplorer implements vscode.Disposable {
  private readonly controller = vscode.tests.createTestController('gora', 'Gora');
  private readonly profile: vscode.TestRunProfile;
  private readonly subscriptions: vscode.Disposable[] = [this.controller];
  private readonly stamps = new Map<string, string>();
  private readonly active = new Set<AbortController>();
  private readonly details = new WeakMap<vscode.FileCoverage, vscode.FileCoverageDetail[]>();
  private ready = Promise.resolve();
  private timer?: NodeJS.Timeout;
  private disposed = false;

  constructor(private readonly compiler: string, report: (e: unknown) => void) {
    this.profile = this.controller.createRunProfile(text('Run Gora Tests', '运行 Gora 测试'), types.Run,
      (request, token) => this.run(request, token), true);
    const coverage = this.controller.createRunProfile(text('Gora Coverage', 'Gora 覆盖率'), types.Coverage,
      (request, token) => this.run(request, token), true);
    coverage.loadDetailedCoverage = async (_, file) => this.details.get(file) ?? [];
    this.controller.refreshHandler = token => this.refresh(token);
    const watcher = vscode.workspace.createFileSystemWatcher('**/*_test.gr');
    const pending = new Map<string, vscode.Uri>();
    const schedule = (uri: vscode.Uri) => {
      const root = folderFor(uri);
      if (!root || !discoverable(root, uri.fsPath)) return;
      pending.set(uri.toString(), uri);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        void this.refresh(undefined, [...pending.values()]).catch(report);
        pending.clear();
      }, 180);
    };
    this.subscriptions.push(watcher, watcher.onDidChange(schedule), watcher.onDidCreate(schedule),
      watcher.onDidDelete(schedule), vscode.workspace.onDidChangeWorkspaceFolders(() => void this.refresh().catch(report)),
      vscode.workspace.onDidSaveTextDocument(doc => {
        if (doc.uri.scheme !== 'file' || !folderFor(doc.uri)) return;
        if (doc.fileName.endsWith('_test.gr')) schedule(doc.uri);
        else if (doc.languageId === 'gora' || /[\\/]gora\.(toml|work|lock)$/.test(doc.fileName)) {
          this.controller.invalidateTestResults();
        }
      }));
    void this.refresh().catch(report);
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    for (const job of this.active) job.abort();
    for (const d of this.subscriptions) d.dispose();
  }

  // Serialize changes so a delayed discovery cannot restore an older tree.
  refresh(token?: vscode.CancellationToken, changed?: readonly vscode.Uri[]) {
    const work = this.ready.then(async () => {
      if (this.disposed || token?.isCancellationRequested || !vscode.workspace.isTrusted) return;
      const abort = new AbortController();
      this.active.add(abort);
      const listener = token?.onCancellationRequested(() => abort.abort());
      try {
        const uris = changed ?? await vscode.workspace.findFiles('**/*_test.gr',
          '**/{node_modules,vendor,dist,.git,.gora}/**', undefined, token);
        const files = uris.filter(uri => {
          const root = folderFor(uri);
          return root && discoverable(root, uri.fsPath);
        }).sort((a, b) => a.fsPath.localeCompare(b.fsPath));
        if (abort.signal.aborted) return;
        if (!changed) {
          const keep = new Set(files.map(uri => uri.toString()));
          for (const [id] of this.controller.items) if (!keep.has(id)) this.remove(id);
          for (const id of this.stamps.keys()) if (!keep.has(id)) this.stamps.delete(id);
        }
        // Bound the number of compiler processes in a large multi-root workspace.
        let index = 0;
        const worker = async () => {
          while (!abort.signal.aborted && index < files.length) {
            await this.discover(files[index++], !changed, abort.signal);
          }
        };
        await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));
      } catch (error) {
        if (!abort.signal.aborted) throw error;
      } finally {
        listener?.dispose();
        this.active.delete(abort);
      }
    });
    this.ready = work.catch(() => {});
    return work;
  }

  private remove(id: string) {
    this.stamps.delete(id);
    this.controller.items.delete(id);
  }

  private async discover(uri: vscode.Uri, force: boolean, signal: AbortSignal) {
    const id = uri.toString();
    const root = folderFor(uri);
    if (!root) return;
    const file = this.controller.items.get(id) ?? this.controller.createTestItem(id, basename(uri.fsPath), uri);
    file.description = dirname(vscode.workspace.asRelativePath(uri, true));
    try {
      const info = await regularFile(root, uri.fsPath);
      if (signal.aborted) return;
      if (!info) return this.remove(id);
      const revision = stamp(info);
      if (!force && this.stamps.get(id) === revision) return;
      const cwd = await testDirectory(uri.fsPath, root);
      const result = await testFile(this.compiler, cwd, uri.fsPath, { list: true, zh }, signal);
      if (result.errors.length) throw new Error(result.errors.join('\n'));
      const lines = (await readFile(uri.fsPath, 'utf8')).split('\n');
      if (signal.aborted) return;
      const children = result.tests.map(t => {
        const item = file.children.get(t.name) ?? this.controller.createTestItem(t.name, t.name, uri);
        const line = t.line - 1;
        const column = nameStart(lines[line], t);
        item.range = new vscode.Range(line, column, line, column + t.name.length);
        item.sortText = String(t.line).padStart(10, '0') + ':' + String(t.column).padStart(8, '0');
        return item;
      });
      this.stamps.set(id, revision);
      if (!children.length) return this.controller.items.delete(id);
      file.error = undefined;
      file.children.replace(children);
    } catch (error) {
      if (signal.aborted) return;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !(error as NodeJS.ErrnoException).syscall?.startsWith('spawn')) {
        return this.remove(id);
      }
      this.stamps.delete(id);
      file.children.replace([]);
      file.error = message(error);
    }
    if (!this.controller.items.get(id)) this.controller.items.add(file);
    else this.controller.invalidateTestResults(file);
  }

  async runFile(uri: vscode.Uri) {
    await this.refresh(undefined, [uri]);
    if (this.disposed) return;
    const file = this.controller.items.get(uri.toString());
    if (!file) throw new Error(text('No Gora tests found in this file.', '此文件没有可运行的 Gora 测试。'));
    await this.run(new vscode.TestRunRequest([file], undefined, this.profile));
  }

  private async run(request: vscode.TestRunRequest, token?: vscode.CancellationToken) {
    await this.ready;
    if (this.disposed || !vscode.workspace.isTrusted || token?.isCancellationRequested) return;
    const groups = selection(request, Array.from(this.controller.items, ([, item]) => item));
    const run = this.controller.createTestRun(request);
    const abort = new AbortController();
    this.active.add(abort);
    const cancel = () => abort.abort();
    const listener = token?.onCancellationRequested(cancel);
    const stop = run.token.onCancellationRequested(cancel);
    const cover = request.profile?.kind === types.Coverage;
    const trace: Trace = new Map();
    try {
      for (const { items } of groups) for (const item of items) run.enqueued(item);
      for (const group of groups) {
        if (abort.signal.aborted) {
          for (const item of group.items) run.skipped(item);
          continue;
        }
        try {
          await this.execute(group, run, cover, trace, abort.signal);
        } catch (error) {
          const reason = message(error);
          const items = group.items.length ? group.items : [group.file];
          for (const test of items) {
            if (abort.signal.aborted) run.skipped(test);
            else run.errored(test, located(test, reason));
          }
        }
      }
      if (!abort.signal.aborted && cover) await this.publishCoverage(run, trace, abort.signal);
    } finally {
      listener?.dispose();
      stop.dispose();
      this.active.delete(abort);
      run.end();
    }
  }

  private async execute(group: Group, run: vscode.TestRun, coverage: boolean, trace: Trace, signal: AbortSignal) {
    const { file, items, names } = group;
    const uri = file.uri!;
    const root = folderFor(uri);
    if (file.error) throw new Error(String(file.error));
    if (!root) throw new Error(text('Test file is outside the workspace.', '测试文件在工作区之外。'));
    const info = await regularFile(root, uri.fsPath);
    if (!info) throw new Error(text('Expected a regular test file.', '请选择普通测试文件。'));
    const revision = stamp(info);
    const obsolete = text('Test file changed. Refresh Gora tests.', '测试文件已更改，请刷新 Gora 测试。');
    if (this.stamps.get(file.id) !== revision) throw new Error(obsolete);
    const cwd = await testDirectory(uri.fsPath, root);
    if (dirty(cwd)) throw new Error(text('Save modified Gora files before testing.', '请先保存修改过的 Gora 文件再运行测试。'));
    const timeout = vscode.workspace.getConfiguration('gora', uri).get<number>('testTimeout', 0);
    signal.throwIfAborted();
    for (const item of items) run.started(item);
    const result = await testFile(this.compiler, cwd, uri.fsPath, { names, coverage, timeout, zh }, signal);
    signal.throwIfAborted();
    const errors = result.errors.join('\n');
    const output = [result.log, errors].filter(Boolean).join('\n');
    if (output) {
      const header = vscode.workspace.asRelativePath(uri, true);
      const target = items.length === 1 ? items[0] : file;
      run.appendOutput((header + '\n' + output.trimEnd() + '\n').replace(/\r?\n/g, '\r\n'), undefined, target);
    }
    const current = await regularFile(root, uri.fsPath);
    signal.throwIfAborted();
    if (!current || stamp(current) !== revision) throw new Error(obsolete);
    const expected = new Set(items.map(t => t.id));
    const results = new Map(result.tests.map(t => [t.name, t]));
    const missing = text('No matching test result. Refresh Gora tests.', '缺少对应结果，请刷新 Gora 测试。');
    if (result.tests.some(t => !expected.has(t.name))) throw new Error(missing);
    if (errors && results.size === items.length) run.errored(file, located(file, errors));
    mergeTrace(trace, result.coverage);
    for (const item of items) {
      const t = results.get(item.id);
      if (!t) {
        run.errored(item, located(item, errors || missing));
      } else if (t.status === 'passed') {
        run.passed(item, t.durationMs!);
      } else {
        const summary = t.status === 'timeout' ? text('Timed out', '测试超时') :
          text('Test failed. Exit code ', '测试失败，退出码 ') + (t.exitCode ?? '?');
        // Only a single-case invocation has unambiguous per-case output.
        const detail = items.length === 1 ? result.log.trim().slice(0, 2048) : '';
        run.failed(item, located(item, detail ? summary + '\n' + detail : summary), t.durationMs!);
      }
    }
  }

  private async publishCoverage(run: vscode.TestRun, trace: Trace, signal: AbortSignal) {
    for (const [path, points] of trace) {
      const uri = vscode.Uri.file(path);
      const root = folderFor(uri);
      if (!root || !await regularFile(root, path).catch(() => undefined)) continue;
      if (signal.aborted) return;
      const details = coverageLines(points).map(([line, row]) => {
        const position = new vscode.Position(line, 0);
        return new vscode.StatementCoverage(row.hit, position, row.branches.map(branch =>
          new vscode.BranchCoverage(branch.hit, position, branch.id)));
      });
      if (details.length) {
        const file = vscode.FileCoverage.fromDetails(uri, details);
        this.details.set(file, details);
        run.addCoverage(file);
      }
    }
  }
}

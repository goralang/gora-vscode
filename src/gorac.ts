import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { checkReport } from './reports';

const execute = promisify(execFile);
const timeout = 30_000;

export function within(root: string, file: string) {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
}

// An input can be shared by several programs. Keep each original selection
// so an open picker can distinguish it from a replacement at the same path.
export function sourcesForInput<T extends { fsPath: string }>(inputs: ReadonlyMap<string, T>, path: string) {
  const matches: { source: string; input: T }[] = [];
  for (const [source, input] of inputs) {
    if (!relative(input.fsPath, path)) matches.push({ source, input });
  }
  return matches;
}

export function entryFile(active: string, folder: string | undefined, setting: string) {
  if (!setting) return active;
  if (!folder || isAbsolute(setting) || !setting.endsWith('.gr') || !within(folder, resolve(folder, setting))) {
    throw new Error('gora.entry must name a .gr file relative to its workspace folder.');
  }
  return resolve(folder, setting);
}

// gorac prints the source path, 1-based code point coordinates and a byte offset.
// Keep any subsequent notes intact, including the origin of a type constraint.
export function diagnostic(stderr: string, entry: string) {
  const [first, ...notes] = stderr.trimEnd().split(/\r?\n/);
  const match = /^\[([EW]\d+)\] (.+?):([1-9]\d*):([1-9]\d*) \[\d+\] (.*)$/.exec(first);
  if (!match) return;
  const [, code, name, line, column, message] = match;
  const file = resolve(dirname(entry), name);
  if (!within(dirname(entry), file)) return;
  return { code, file, line: Number(line) - 1, column: Number(column) - 1,
    message: [message, ...notes].join('\n') };
}

export function columns(text: string, column: number) {
  let start = 0;
  for (const rune of text) {
    if (column-- === 0) return [start, start + rune.length];
    start += rune.length;
  }
  return [start, start];
}

type Issue = NonNullable<ReturnType<typeof diagnostic>> & { utf16?: number[] };

export async function check(compiler: string, entry: string, warn: boolean, zh: boolean,
  signal: AbortSignal, json = false): Promise<Issue | undefined> {
  const args = [zh ? '--lang=zh' : '--lang=en', 'check'];
  if (warn) args.push('--warn-types');
  if (json) args.push('--json');
  args.push(entry);
  let streams: { stdout: string; stderr: string };
  let exit = 0;
  try {
    streams = await execute(compiler, args, { signal, timeout, windowsHide: true, maxBuffer: 17 * 1024 * 1024 });
  } catch (error) {
    const failure = error as { code?: number; stdout: string; stderr: string };
    if (failure.code !== 1) throw error;
    streams = failure;
    exit = 1;
  }
  if (json) {
    const issue = checkReport(streams.stdout, exit);
    if (!issue) return;
    const file = resolve(dirname(entry), issue.file);
    if (!within(dirname(entry), file)) throw new Error(issue.message);
    return { ...issue, file };
  }
  const output = streams.stderr;
  if (!output && !exit) return;
  const result = diagnostic(output, entry);
  if (!result) throw new Error(output.trim());
  return result;
}

export async function format(compiler: string, text: string, signal: AbortSignal) {
  // fmt reads a path. Never write into a project or save the user's buffer.
  const dir = await mkdtemp(join(tmpdir(), 'gora-fmt-'));
  try {
    const input = join(dir, 'input.gr');
    await writeFile(input, text, { signal });
    const { stdout } = await execute(compiler, ['fmt', input], {
      signal, timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024
    });
    if (!stdout && text.trim()) throw new Error('gorac fmt returned no text.');
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function supports(version: string, minor: number) {
  const match = /^gorac v(\d+)\.(\d+)\.\d+(?=[\s+-]|$)/.exec(version);
  return !!match && (+match[1] > 2 || (+match[1] === 2 && +match[2] >= minor));
}

export function nativeServer(version: string) { return supports(version, 2); }
export function reports(version: string) { return supports(version, 5); }

export async function version(compiler: string) {
  const { stdout } = await execute(compiler, ['version'], { timeout: 5000, windowsHide: true });
  return stdout.trim();
}

export type Action = 'run' | 'runFile' | 'runFileWithInput' | 'runTestFile' |
  'dev' | 'test' | 'coverage' | 'workCheck' | 'workTest';

// Stop at the containing VS Code folder. The compiler owns manifest parsing,
// entry selection, workspace membership, and dependency resolution.
async function findRoot(file: string, folder: string | undefined, marker: string) {
  if (!folder) return;
  for (let dir = dirname(file); within(folder, dir); dir = dirname(dir)) {
    try {
      if ((await stat(join(dir, marker))).isFile()) return dir;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (dir === dirname(dir)) break;
  }
}

export async function testDirectory(file: string, folder?: string) {
  return await findRoot(file, folder, 'gora.toml') ?? dirname(file);
}

export async function invocation(action: Action, active: string, folder: string | undefined, entry: string,
  input?: string) {
  if (action === 'runTestFile') {
    if (!isAbsolute(active) || !active.endsWith('_test.gr') || !(await stat(active)).isFile()) {
      throw new Error('Select a Gora test file (*_test.gr).');
    }
    const cwd = await testDirectory(active, folder);
    return { cwd, args: ['test', active] };
  }
  if (action === 'runFile' || action === 'runFileWithInput') {
    // The context menu targets this exact file, even inside another project's tree.
    if (!isAbsolute(active) || !active.endsWith('.gr') || !(await stat(active)).isFile()) {
      throw new Error('Select a Gora source file (.gr) to run.');
    }
    const args = ['run', active];
    if (action === 'runFileWithInput') {
      if (!input || !isAbsolute(input) || !(await stat(input)).isFile()) {
        throw new Error('Select one local input file.');
      }
      args.push('--', input);
    }
    return { cwd: dirname(active), args };
  }
  if (action === 'workCheck' || action === 'workTest') {
    const cwd = await findRoot(active, folder, 'gora.work');
    if (!cwd) throw new Error('Open a file under a gora.work workspace in this folder.');
    return { cwd, args: ['work', action === 'workCheck' ? 'check' : 'test'] };
  }
  if (action === 'test' || action === 'coverage') {
    const cwd = await findRoot(active, folder, 'gora.toml');
    if (!cwd) throw new Error('Open a file in a Gora project with gora.toml.');
    return { cwd, args: action === 'test' ? ['test'] : ['test', '--cover'] };
  }
  if (!entry) {
    const cwd = await findRoot(active, folder, 'gora.toml');
    if (cwd) return { cwd, args: [action] };
  }
  const file = entryFile(active, folder, entry);
  return { cwd: folder ?? dirname(file), args: [action, file] };
}

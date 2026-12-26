import type { TestItem, TestRunRequest } from 'vscode';
import type { Stats } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { columns, within } from './gorac';
import type { TestCase } from './reports';

export function discoverable(root: string, file: string) {
  return file.endsWith('_test.gr') && within(root, file) &&
    !relative(root, file).split(sep).some(part =>
      part.startsWith('.') || ['node_modules', 'vendor', 'dist'].includes(part));
}

// Skip symlinked files and directories, even when the search service follows links.
export async function regularFile(root: string, file: string) {
  if (!within(root, file)) return;
  const [base, target, info] = await Promise.all([realpath(root), realpath(file), stat(file)]);
  if (info.isFile() && within(base, target) && !relative(resolve(base, relative(root, file)), target)) return info;
}

export function stamp(info: Stats) {
  return [info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
}

export function nameStart(line: string | undefined, test: TestCase) {
  const start = line ? columns(line, test.column - 1)[0] : 0;
  if (!line?.startsWith(test.name, start) || /^[\p{L}\p{N}_]/u.test(line.slice(start + test.name.length))) {
    throw new Error('Test declaration changed. Refresh Gora tests.');
  }
  return start;
}

export interface Group {
  file: TestItem;
  items: TestItem[];
  names?: string[];
}

// Resolve IDs against the current tree. A repeated function name in another file
// is a separate test, even when the UI includes both a file and a child.
export function selection(request: Pick<TestRunRequest, 'include' | 'exclude'>, files: Iterable<TestItem>) {
  function key(item: TestItem) { return item.uri!.toString() + '\0' + item.id; }
  const include = request.include && new Set(request.include.map(key));
  const exclude = new Set(request.exclude?.map(key));
  const groups: Group[] = [];
  for (const file of files) {
    if (exclude.has(key(file))) continue;
    const entire = !include || include.has(key(file));
    const items = Array.from(file.children, ([, child]) => child)
      .filter(child => (entire || include?.has(key(child))) && !exclude.has(key(child)));
    if (items.length || (entire && file.error)) {
      const names = entire && items.length === file.children.size ? undefined : items.map(t => t.id);
      groups.push({ file, items, names });
    }
  }
  return groups;
}

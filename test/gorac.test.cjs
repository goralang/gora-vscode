const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { diagnostic, columns, entryFile, sourcesForInput } = require('../out/gorac');

const folder = path.resolve('中文 project');
const entry = path.join(folder, 'src', 'main.gr');

test('matches a saved input by full path, including spaces and Unicode', () => {
  const selected = { fsPath: path.join(folder, '😀 data', 'sample.json') };
  const choices = new Map([[entry, selected]]);
  assert.deepEqual(sourcesForInput(choices, path.join(folder, 'sample.json')), []);
  assert.deepEqual(sourcesForInput(choices, path.dirname(selected.fsPath)), []);
  assert.deepEqual(sourcesForInput(choices, selected.fsPath + '.bak'), []);
  assert.deepEqual(sourcesForInput(choices, selected.fsPath), [{ source: entry, input: selected }]);
});

test('a shared input retains independent sources and detects replaced selections', () => {
  const selected = { fsPath: path.join(folder, 'sample.json') };
  const other = path.join(folder, 'tools', 'main.gr');
  const choices = new Map([[entry, selected], [other, { ...selected }]]);
  const all = () => sourcesForInput(choices, selected.fsPath);
  const original = all();
  assert.deepEqual(original.map(m => m.source), [entry, other]);
  assert.equal(original[1].input, choices.get(other));
  choices.set(entry, { ...selected });
  assert.notEqual(original[0].input, all()[0].input);
  choices.delete(other);
  assert.deepEqual(all().map(m => m.source), [entry]);
  choices.set(entry, { fsPath: path.join(folder, 'valid.json') });
  assert.deepEqual(all(), []);
});

test('checks a configured entry instead of treating a library as a program', () => {
  assert.equal(entryFile(entry, undefined, ''), entry);
  assert.equal(entryFile(path.join(folder, 'src/lib.gr'), folder, 'src/main.gr'), entry);
  for (const bad of ['../outside.gr', 'main.go', entry, 'src/../../outside.gr']) {
    assert.throws(() => entryFile(entry, folder, bad));
  }
  assert.throws(() => entryFile(entry, undefined, 'main.gr'));
});

test('matches diagnostics without splitting drive letters, spaces or the message', () => {
  assert.deepEqual(diagnostic('[E011] ' + entry + ':4:2 [23] 未定义的变量 "x:1:2 [0]"\n', entry),
    { code: 'E011', file: entry, line: 3, column: 1, message: '未定义的变量 "x:1:2 [0]"' });
  const warning = '[W001] lib/a.gr:3:7 [10] expected int\r\n  type required at main.gr:1:1 [0]\r\n';
  assert.deepEqual(diagnostic(warning, entry), {
    file: path.join(folder, 'src/lib/a.gr'), code: 'W001', line: 2, column: 6,
    message: 'expected int\n  type required at main.gr:1:1 [0]'
  });
});

test('rejects diagnostics outside the entry tree and unlocated tool errors', () => {
  for (const message of ['[E001] ../secret:1:1 [0] error', 'gorac: failed', 'usage: gorac',
    '[E001] main.gr:0:0 [1] invalid', '']) assert.equal(diagnostic(message, entry), undefined);
});

test('maps code points to UTF-16, including tabs, combining marks and EOF', () => {
  const text = '\t中😀a\u0301';
  assert.deepEqual(columns(text, 2), [2, 4]);
  assert.deepEqual(columns(text, 3), [4, 5]);
  assert.deepEqual(columns(text, 4), [5, 6]);
  assert.deepEqual(columns(text, 5), [6, 6]);
});

const { mkdtemp, mkdir, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { nativeServer, invocation } = require('../out/gorac');

test('selects the native server only for recognized Gora 2.2+ binaries', () => {
  for (const version of ['v2.2.0', 'v2.3.0', 'v2.4.0', 'v2.10.1', 'v3.0.0', 'v2.2.0-rc.1']) {
    assert.equal(nativeServer('gorac ' + version + ' (hash, LLVM, linux/amd64)'), true);
  }
  for (const version of ['gorac v2.1.1', 'gorac v1.99.0', '2.2.0', 'gorac v2.2.0oops', '']) {
    assert.equal(nativeServer(version), false);
  }
});

test('Run Gora File passes exactly the selected source and uses its own directory', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'Gora 编辑器 '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'demo files');
  const file = path.join(dir, '甲 & 乙.gr');
  await mkdir(dir);
  await writeFile(path.join(root, 'gora.toml'), '');
  await writeFile(file, 'main()=>{}');
  for (const setting of ['', 'other.gr']) {
    assert.deepEqual(await invocation('runFile', file, root, setting), {cwd: dir, args: ['run', file]});
  }
  assert.deepEqual(await invocation('runFile', file, undefined, ''), {cwd: dir, args: ['run', file]});
  const folder = path.join(dir, 'folder.gr');
  await mkdir(folder);
  for (const invalid of [folder, 'relative.gr', path.join(root, 'gora.toml'), path.join(dir, 'missing.gr')]) {
    await assert.rejects(invocation('runFile', invalid, root, ''));
  }
});

test('Run with Input passes one absolute path after -- and never changes the normal run', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'Gora 示例 '));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, '工作区');
  const file = path.join(cwd, 'load & inspect.gr');
  const input = path.join(root, '--测试 $x & (1).json');
  await mkdir(cwd);
  await writeFile(file, 'main()=>{}');
  await writeFile(path.join(cwd, 'gora.toml'), '');
  await writeFile(input, '[]');
  const run = (source, data) => invocation('runFileWithInput', source, cwd, 'ignored.gr', data);
  assert.deepEqual(await run(file, input), { cwd, args: ['run', file, '--', input] });
  assert.deepEqual(await invocation('runFile', file, cwd, '', input), { cwd, args: ['run', file] });
  for (const invalid of [undefined, '', '.', 'missing.txt', root, path.join(root, 'missing.txt')]) {
    await assert.rejects(run(file, invalid));
  }
  await assert.rejects(run(input, file));
});

test('tasks choose the nearest manifest, keep explicit entries and stop at the folder boundary', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'Gora 示例 '));
  t.after(() => rm(root, {recursive: true, force: true}));
  const member = path.join(root, 'member');
  const src = path.join(member, 'src');
  const lib = path.join(src, 'lib.gr');
  await mkdir(src, { recursive: true });
  await writeFile(path.join(root, 'gora.work'), '{}');
  await writeFile(path.join(root, 'gora.toml'), '');
  await writeFile(path.join(member, 'gora.toml'), '');
  for (const [action, args] of Object.entries({
    test: ['test'], coverage: ['test', '--cover'], run: ['run'], dev: ['dev']
  })) {
    assert.deepEqual(await invocation(action, lib, root, ''), {cwd: member, args});
  }
  for (const [action, cmd] of [['workCheck', 'check'], ['workTest', 'test']]) {
    assert.deepEqual(await invocation(action, lib, root, ''), {cwd: root, args: ['work', cmd]});
    await assert.rejects(invocation(action, lib, member, ''), /gora\.work/);
  }
  await assert.rejects(invocation('test', lib, src, ''), /gora\.toml/);
  assert.deepEqual(await invocation('run', lib, src, ''), {cwd: src, args: ['run', lib]});
  assert.deepEqual(await invocation('dev', lib, undefined, ''), {cwd: src, args: ['dev', lib]});
  assert.deepEqual(await invocation('run', lib, root, 'demo & app.gr'), {
    cwd: root, args: ['run', path.join(root, 'demo & app.gr')]
  });
  await assert.rejects(invocation('run', lib, root, '../invalid.gr'), /gora\.entry/);
});

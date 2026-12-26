const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { discoverable, regularFile, selection } = require('../out/testFiles');
const { argumentsFor, runDriver } = require('../out/testProcess');
const { invocation, testDirectory } = require('../out/gorac');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'Gora 测试 '));
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 4 }));
  return root;
}

test('discovery excludes dependency caches, output, hidden paths and symlinks', async t => {
  const root = await fixture(t);
  const file = path.join(root, '甲 & 乙_test.gr');
  for (const dir of ['.gora', 'dist', 'vendor', 'node_modules', '.git', '.cache', '..']) {
    assert.ok(!discoverable(root, path.join(root, dir, 'nested', 'a_test.gr')));
  }
  assert.ok(!discoverable(root, path.join(root, 'a.gr')));
  await fs.writeFile(file, 'test_1()=>true');
  assert.ok(discoverable(root, file));
  assert.ok(await regularFile(root, file));
  assert.ok(!await regularFile(root, root));
  const other = await fixture(t);
  await fs.writeFile(path.join(other, 'b_test.gr'), '');
  const link = path.join(root, 'linked');
  await fs.symlink(other, link, process.platform === 'win32' ? 'junction' : 'dir');
  assert.ok(!await regularFile(root, path.join(link, 'b_test.gr')));
  assert.ok(!await regularFile(root, path.join(other, 'b_test.gr')));
});

test('right click and discovery use the nearest project or the loose file directory', async t => {
  const root = await fixture(t);
  const app = path.join(root, 'demo');
  const tests = path.join(app, 'tests');
  await fs.mkdir(tests, { recursive: true });
  const file = path.join(tests, '甲 & 乙_test.gr');
  await fs.writeFile(file, 'test_1()=>true');
  await fs.writeFile(path.join(root, 'gora.toml'), '');
  await fs.writeFile(path.join(app, 'gora.toml'), '');
  for (const [folder, cwd] of [[root, app], [tests, tests], [undefined, tests]]) {
    assert.equal(await testDirectory(file, folder), cwd);
    assert.deepEqual(await invocation('runTestFile', file, folder, 'wrong.gr'), { cwd, args: ['test', file] });
  }
  for (const bad of [tests, 'x_test.gr', path.join(app, 'gora.toml'), path.join(app, 'missing_test.gr')]) {
    await assert.rejects(invocation('runTestFile', bad, root, ''));
  }
});

function suite(uri) {
  const children = new Map();
  for (const id of ['test_one', 'test_one_extra', 'test_two']) children.set(id, { id, uri });
  return { uri, id: uri, children };
}

test('honors source order, parent and child inclusions and last-priority exclusions', () => {
  const a = suite('file:///a/demo_test.gr'), b = suite('file:///b/demo_test.gr');
  const [one, extra, two] = a.children.values();
  function select(include, exclude) {
    return selection({ include, exclude }, [a, b]).map(g => [g.file.id, g.names ?? 'all']);
  }
  assert.deepEqual(select(), [[a.id, 'all'], [b.id, 'all']]);
  assert.deepEqual(select([]), []);
  assert.deepEqual(select([two, one, one]), [[a.id, ['test_one', 'test_two']]]);
  assert.deepEqual(select([one, a], [extra]), [[a.id, ['test_one', 'test_two']]]);
  assert.deepEqual(select([a, b], [a, b.children.get('test_one')]), [[b.id, ['test_one_extra', 'test_two']]]);
  assert.deepEqual(select([one], [a]), []);
  assert.deepEqual(select([a], [one, extra, two]), []);
  assert.deepEqual(select(undefined, [one, b]), [[a.id, ['test_one_extra', 'test_two']]]);
  assert.deepEqual(select([{ ...one }], []), [[a.id, ['test_one']]]);
});

test('list never requests execution, precise selection uses separate literal arguments', () => {
  const file = path.resolve('a & b (1)_test.gr');
  const names = ['test_one', 'test_two'];
  for (const timeout of [-1, 1.25, 86_400_001, '--cover', NaN]) {
    assert.throws(() => argumentsFor(file, { timeout }));
  }
  const args = argumentsFor(file, { list: true, zh: true, names, coverage: true, timeout: 300 });
  assert.deepEqual(args, ['--lang=zh', 'test', file, '--json', '--list']);
  assert.deepEqual(argumentsFor(file, { names, coverage: true, timeout: 300 }),
    ['--lang=en', 'test', file, '--json', '--exact', names[0], '--exact', names[1], '--cover', '--timeout', '300']);
  assert.deepEqual(argumentsFor(file, { timeout: 0 }), ['--lang=en', 'test', file, '--json']);
});

test('driver separates streams, drains excessive logs, preserves exit 1 and rejects tool errors', async t => {
  const root = await fixture(t);
  const signal = AbortSignal.timeout(15000);
  const run = text => runDriver(process.execPath, root, ['-e', text], signal, false);
  const r = await run("console.error('PASS fake'); process.stderr.write('x'.repeat(1024*1024)); console.log('{}'); process.exitCode=1");
  assert.equal(r.code, 1);
  assert.equal(r.stdout.trim(), '{}');
  assert.match(r.log, /^PASS fake/);
  assert.match(r.log, /truncated/);
  assert.ok(r.log.length < 140000);
  await assert.rejects(run("console.error('usage'); process.exitCode=2"), /usage/);
  await assert.rejects(runDriver(path.join(root, 'missing'), root, [], signal, false), { code: 'ENOENT' });
  await assert.rejects(runDriver(process.execPath, root, [], AbortSignal.abort(), true), { name: 'AbortError' });
});

test('cancellation stops both driver and child without executing a late side effect', { timeout: 18000 }, async t => {
  const dir = await fixture(t);
  const signal = new AbortController();
  const task = runDriver(process.execPath, dir, ['-e', `
    require("node:child_process").spawn(process.execPath, ["-e",
      "const f=require('node:fs'); f.writeFileSync('start','');setTimeout(()=>f.writeFileSync('late',''),1500)"],
      {stdio:'inherit'});
  `], signal.signal, false);
  t.after(() => signal.abort());
  const done = assert.rejects(task, /Cancel/);
  for (let i = 0; i < 300 && !(await fs.readdir(dir)).includes('start'); i++) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.ok((await fs.readdir(dir)).includes('start'));
  signal.abort();
  await done;
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.deepEqual(await fs.readdir(dir), ['start']);
});

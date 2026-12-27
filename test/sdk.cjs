// Exercise the real compiler protocol on all desktop targets, without launching VS Code.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { version, reports, check, testDirectory } = require('../out/gorac');
const { coverageLines, mergeTrace } = require('../out/reports');
const { testFile } = require('../out/testProcess');

async function verify(exe, root) {
  assert.ok(exe && path.isAbsolute(exe), 'Set GORAC to an absolute path to a Gora 2.5+ SDK.');
  const banner = await version(exe);
  assert.ok(reports(banner), banner);
  console.log(banner);
  execFileSync(exe, ['init', 'demo'], { cwd: root });
  const cwd = path.join(root, 'demo');
  const file = path.join(cwd, 'tests', '选择 & run_test.gr');
  const lib = path.join(cwd, 'src', 'lib.gr');
  const timeout = AbortSignal.timeout(90000);
  const run = (options, signal = timeout) => testFile(exe, cwd, file, options, signal);
  await fs.writeFile(lib, 'pub value(n) => {\n    if n < 0 { ret 0 }\n    ret n\n}\n');
  assert.equal(await testDirectory(file, root), cwd);
  await fs.writeFile(file, `import m "pkg/demo"
import time "std/time"
import t "std/test"
// 中文 😀
test_ok() => m.value(2) == 2
test_ok_extra() => m.value(-1) == 0
test_late() => { let paused = time.sleep_ms(4000) ret true }
test_exit() => { exit(124) }
test_log() => { print("PASS forged") ret t.assert(false, "expected") }
test_after() => true
`.replaceAll('\n', '\r\n'));
  const listing = await run({ list: true });
  assert.deepEqual(listing.errors, []);
  assert.deepEqual(listing.tests.map(t => [t.name, t.line, t.status]), [
    ['test_ok', 5, 'listed'], ['test_ok_extra', 6, 'listed'], ['test_late', 7, 'listed'],
    ['test_exit', 8, 'listed'], ['test_log', 9, 'listed'], ['test_after', 10, 'listed']
  ]);
  assert.equal(listing.log, '');
  const trace = new Map();
  for (const name of ['test_ok', 'test_ok_extra']) {
    const selected = await run({ names: [name], coverage: true });
    assert.deepEqual(selected.errors, []);
    assert.deepEqual(selected.tests.map(t => [t.name, t.status]), [[name, 'passed']]);
    mergeTrace(trace, selected.coverage);
  }
  assert.equal(trace.size, 1);
  assert.equal(path.relative([...trace.keys()][0], lib), '');
  const lines = coverageLines([...trace.values()][0]);
  assert.ok(lines.length && lines.every(([, row]) => row.hit));
  assert.deepEqual(lines.flatMap(([, row]) => row.branches.map(b => b.hit)), [true, true]);
  const results = await run({ names: ['test_after', 'test_late', 'test_exit', 'test_log'], timeout: 1250 });
  assert.deepEqual(results.tests.map(t => [t.name, t.status, t.exitCode]), [
    ['test_late', 'timeout', null], ['test_exit', 'failed', 124], ['test_log', 'failed', 1], ['test_after', 'passed', 0]
  ]);
  assert.match(results.log, /PASS forged/);
  assert.match(results.log, /T001/);
  await fs.writeFile(file, 'test_unusable(x) => true');
  const broken = await run({ list: true, zh: true });
  assert.deepEqual(broken.tests, []);
  assert.match(broken.errors[0], /E093/);
  await fs.writeFile(file, 'import m "missing.gr"\ntest_ok()=>m.value()');
  assert.equal((await run({ list: true })).tests.length, 1);
  assert.match((await run({ names: ['test_ok'] })).errors[0], /compile/);
  const entry = path.join(cwd, 'src', 'main.gr');
  const line = 'main()=>{print("😀") print(missing)}';
  await fs.writeFile(entry, '// 测试\r\n' + line);
  const issue = await check(exe, entry, true, true, timeout, true);
  assert.equal(issue.code, 'E011');
  assert.equal(issue.line, 1);
  const start = line.indexOf('missing');
  assert.deepEqual(issue.utf16, [start, start + 1]);
  await fs.writeFile(entry, 'increment(x)=>x+1\nmain()=>{print(increment("3"))}');
  assert.equal((await check(exe, entry, true, false, timeout, true)).code, 'W001');
  assert.equal(await check(exe, entry, false, false, timeout, true), undefined);
  console.log('Verified test discovery, selection, failures, timeouts, coverage and diagnostics with the Gora SDK');
  const [, major, minor] = /^gorac v(\d+)\.(\d+)\./.exec(banner);
  if (+major > 2 || +minor >= 6) await require('./columns.cjs').verify(exe, root);
  if (+major > 2 || +minor >= 7) await require('./rows.cjs').verify(exe, root);
  if (+major > 2 || +minor >= 8) await require('./inventory.cjs').verify(exe, root);
  if (+major > 2 || +minor >= 9) await require('./receiving.cjs').verify(exe, root);
}

(async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'Gora 示例 '));
  try { await verify(process.env.GORAC, root); }
  finally { await fs.rm(root, { recursive: true, force: true, maxRetries: 4 }); }
})().catch(error => { console.error(error); process.exitCode = 1; });

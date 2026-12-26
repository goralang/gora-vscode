const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { checkReport, testReport, mergeTrace, coverageLines } = require('../out/reports');
const { reports } = require('../out/gorac');
const { nameStart } = require('../out/testFiles');

const cwd = path.resolve('测试 project');
const relative = path.join('tests', '甲 & 乙_test.gr');
const file = path.join(cwd, relative);
const location = { file: relative, member: '', root: '.', name: 'test_one', line: 2, column: 3, byteOffset: 12 };
const good = { ...location, status: 'passed', exitCode: 0, durationMs: 12 };
const noFailures = { errors: 0, passed: 1, failed: 0, timeout: 0, total: 1 };
const base = { version: 1, tests: [good], summary: noFailures, errors: [], mode: 'run', coverage: null };
const report = (value, code = 0, list = false) => testReport(JSON.stringify(value), code, file, cwd, list);

test('selects structured tools only on recognized Gora 2.5+ SDKs', () => {
  for (const v of ['2.5.0', '2.5.0-rc.1', '2.12.0', '3.0.0']) {
    assert.ok(reports('gorac v' + v + ' (commit, LLVM, windows/amd64)'));
  }
  for (const v of ['gorac v2.4.0', 'gorac v1.5.0', 'gorac dev', '2.5.0', 'gorac v2.5.0oops', '']) {
    assert.ok(!reports(v));
  }
});

test('uses the SDK UTF-16 range and keeps multiline notes and EOF intact', () => {
  const issue = { ...location, utf16Column: 3, utf16Width: 2, code: 'E011', severity: 'error',
    message: '缺少符号\n  行号附注' };
  const doc = { version: 1, error: '', ok: false, diagnostics: [issue] };
  const parse = (d, exit) => checkReport(JSON.stringify(d), exit);
  assert.deepEqual(parse(doc, 1), { line: 1, column: 2, file: relative, utf16: [3, 5],
    code: 'E011', message: issue.message });
  const warning = { ...issue, utf16Width: 0, code: 'W001', severity: 'warning' };
  assert.deepEqual(parse({ ...doc, ok: true, diagnostics: [warning] }, 0).utf16, [3, 3]);
  assert.equal(parse({ ...doc, ok: true, diagnostics: [] }, 0), undefined);
  assert.throws(() => parse({ ...doc, diagnostics: [], error: 'missing entry' }, 1), /missing entry/);
  for (const bad of [{ line: 0 }, { utf16Width: 3 }, { utf16Column: -1 }, { code: 'W001' }, { file: '' }]) {
    assert.throws(() => parse({ ...doc, diagnostics: [{ ...issue, ...bad }] }, 1));
  }
  assert.throws(() => parse(doc, 0));
  assert.throws(() => parse({ ...doc, diagnostics: [] }, 1));
});

test('discovery uses code point columns and rejects stale names', () => {
  const listed = { ...good, status: 'listed', exitCode: null, durationMs: null };
  const input = { ...base, tests: [listed], mode: 'list', summary: { ...noFailures, passed: 0 } };
  const row = report(input, 0, true).tests[0];
  assert.equal(nameStart('😀 test_one()=>true', row), 3);
  assert.throws(() => nameStart('😀 test_two()=>true', row));
  assert.throws(() => nameStart('😀 test_one_extra()=>true', row));
  assert.deepEqual(report({ ...input, tests: [], summary: { ...input.summary, total: 0 } }, 0, true).tests, []);
  assert.throws(() => report({ ...input, tests: [good] }, 0, true));
});

test('keeps a false result, active exit 124, timeout and later pass distinct', () => {
  const t = (name, status, code) => ({ ...good, name, status, exitCode: code });
  const tests = [t('test_a', 'failed', 1), t('test_b', 'failed', 124), t('test_c', 'timeout', null), good];
  const input = { ...base, tests, summary: { ...noFailures, total: 4, failed: 2, timeout: 1 }, future: true };
  assert.deepEqual(report(input, 1).tests.map(t => [t.name, t.status, t.exitCode, t.durationMs]),
    tests.map(t => [t.name, t.status, t.exitCode, 12]));
  assert.throws(() => report(input));
  const compile = { ...base, tests: [], errors: [{ stage: 'compile', message: 'syntax' }],
    summary: { ...noFailures, total: 0, passed: 0, errors: 1 } };
  assert.deepEqual(report(compile, 1).errors, ['[compile] syntax']);
});

test('never infers success from logs, wrong files, duplicates or inconsistent reports', () => {
  const invalid = [
    { version: 2 }, { tests: null }, { mode: 'list' }, { errors: [{}] },
    { tests: [good, good], summary: { ...noFailures, passed: 2, total: 2 } },
    { summary: { ...noFailures, total: 200 } }, { coverage: { files: {} } }
  ];
  for (const patch of invalid) assert.throws(() => report({ ...base, ...patch }));
  for (const patch of [{ member: 'other' }, { file: 'other_test.gr' }, { name: 'test_ --cover' },
    { exitCode: 1 }, { durationMs: -1 }, { durationMs: 1.1 }, { byteOffset: -1 }, { status: 'unknown' }]) {
    assert.throws(() => report({ ...base, tests: [{ ...good, ...patch }] }));
  }
  assert.throws(() => report(base, 2));
  for (const raw of ['', 'PASS tests/one_test.gr test_one', JSON.stringify(base) + '\n{}']) {
    assert.throws(() => testReport(raw, 0, file, cwd, false));
  }
});

test('unions per-file hits without double counting shared modules or branch directions', () => {
  const coverage = points => ({ files: { 'src/lib.gr': points },
    lines: { hit: 1, total: 2 }, branches: { hit: 1, total: 2 } });
  const a = coverage({ 2: 1, 4: 0, '2,7,0': 1, '2,7,1': 0 });
  const b = coverage({ 2: 0, 4: 1, '2,7,0': 0, '2,7,1': 1 });
  const trace = new Map();
  for (const value of [a, b, a]) mergeTrace(trace, report({ ...base, coverage: value }).coverage);
  assert.deepEqual([...trace.keys()], [path.join(cwd, 'src/lib.gr')]);
  assert.deepEqual(coverageLines([...trace.values()][0]), [
    [1, { hit: true, branches: [{ id: '7/0', hit: true }, { id: '7/1', hit: true }] }],
    [3, { hit: true, branches: [] }]
  ]);
  for (const invalid of [{ 2: 1, '2,7,0': 1 }, { 0: 0 }, { '1,1,3': 1 }, { '1,4': 0 }, { 2: -1 }]) {
    assert.throws(() => report({ ...base, coverage: coverage(invalid) }));
  }
});

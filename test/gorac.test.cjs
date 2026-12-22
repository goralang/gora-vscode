const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { diagnostic, columns, entryFile } = require('../out/gorac');

const folder = path.resolve('中文 project');
const entry = path.join(folder, 'src', 'main.gr');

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

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const tm = require('vscode-textmate');
const onig = require('vscode-oniguruma');
const manifest = require('../package.json');

let registry, grammar;
before(async () => {
  await onig.loadWASM(fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm')));
  const { scopeName, path } = manifest.contributes.grammars[0];
  registry = new tm.Registry({
    onigLib: Promise.resolve(onig),
    loadGrammar: async scope => scope === scopeName ? require('../' + path) : null
  });
  grammar = await registry.loadGrammar(scopeName);
});
after(() => registry.dispose());

function tokens(text, scope) {
  let stack = tm.INITIAL;
  const matches = [];
  for (const line of text.split('\n')) {
    const result = grammar.tokenizeLine(line, stack);
    stack = result.ruleStack;
    for (const token of result.tokens) {
      if (token.scopes.includes(scope + '.gora')) matches.push(line.slice(token.startIndex, token.endIndex));
    }
  }
  return matches;
}

test('loop jumps are contextual, not reserved identifiers', () => {
  const source = [
    'loop x in xs { if x == 0 { break } if x < 0 { continue } }',
    '    break // continue', '    continue', 'let break = 2', 'let x = continue',
    'break(n) => n', 'item.continue()', 'print("break") // continue', 'let obj = { break: 2 }'
  ].join('\n');
  assert.deepEqual(tokens(source, 'keyword.control.loop'), ['break', 'continue', 'break', 'continue']);
});

test('floats include signed exponents while slice bounds stay integers', () => {
  const source = '[-0.0, 1e3, 1.25E-2, 5e+4, xs[1..3], 7 / 2, "3.4"] // 2e4';
  assert.deepEqual(tokens(source, 'constant.numeric.float'), ['0.0', '1e3', '1.25E-2', '5e+4']);
  assert.deepEqual(tokens(source, 'constant.numeric.integer'), ['1', '3', '7', '2']);
  assert.deepEqual(tokens('01.2 2e 2. .3 12foo 4E+', 'constant.numeric.float'), []);
});

test('signatures distinguish parameters, qualified types and result types from values', () => {
  const source = [
    'pub scale(n: float, other, span: lib.Span): result[float, Err] => ok(n)',
    'echo(value: string): string => value',
    'let result = { key: value, float: other }', 'print("f(a: int): int => a")'
  ].join('\n');
  assert.deepEqual(tokens(source, 'variable.parameter'), ['n', 'other', 'span', 'value']);
  assert.deepEqual(tokens(source, 'storage.type'), ['float', 'lib.Span', 'result', 'float', 'Err', 'string', 'string', 'let']);
});

test('Gora 2.4 array types are scoped to parameter and return annotations', () => {
  const source = [
    'pub keep(xs:[int], names: [ string ], other): [int] => xs[1..]',
    'words(xs: [string]):[ string ]=>xs',
    'print([int], xs[string], { names: [string] }, "[int]") // xs: [string]',
    'print(xs[1..3])'
  ].join('\n');
  assert.deepEqual(tokens(source, 'variable.parameter'), ['xs', 'names', 'other', 'xs']);
  assert.deepEqual(tokens(source, 'storage.type'), ['int', 'string', 'int', 'string', 'string']);
  assert.deepEqual(tokens(source, 'constant.numeric.integer'), ['1', '1', '3']);
  assert.deepEqual(tokens('f(a: [1], b: [[int]], c: [int, int]) => a', 'storage.type'), []);
});

test('Gora 2.7 record arrays keep their qualified type in all four annotations', () => {
  const source = [
    'type Batch { sample: model.Row, rows: [model.Row], names: [Name] }',
    'pub keep(xs: [ m . item ], other: [row]): [ m . item ] => xs',
    'read(raw): result[[model.Row], string] => ok([])',
    'print([Row], rows[Row], { names: [Name] }, "[Row]") // rows: [model.Row]'
  ].join('\n');
  assert.deepEqual(tokens(source, 'storage.type'), ['type', 'model.Row', 'model.Row', 'Name',
    'm . item', 'row', 'm . item', 'result', 'model.Row', 'string']);
  assert.deepEqual(tokens(source, 'variable.other.property'), ['sample', 'rows', 'names']);
  assert.deepEqual(tokens(source, 'variable.parameter'), ['xs', 'other', 'raw']);
  assert.deepEqual(tokens('f(a: [x.y.z], b: [[Row]], c: [Row(1)]) => b', 'storage.type'), []);
});

test('member names are distinct from qualified calls, types, slices, strings and comments', () => {
  const source = [
    'inspect(data: rows.Report): rows.Reading => data.alerts[0]',
    'if row.enabled && row.celsius >= 80.0 { print(row . label) }',
    'print(json.get_int(row, "row.id"), json.get_bool (row, "enabled"))',
    'print(rows[0..end], rows[..start], 1.2) // row.id'
  ].join('\n');
  assert.deepEqual(tokens(source, 'variable.other.property'), ['alerts', 'enabled', 'celsius', 'label']);
  assert.deepEqual(tokens(source, 'entity.name.function'), ['inspect', 'print', 'print', 'get_int', 'get_bool', 'print']);
});

test('Gora 2.6 array types stay in record and function annotations, including result success', () => {
  const source = [
    'pub type Batch { ids: [int], labels: [string], celsius: [ float ], enabled:[bool] }',
    'type Response {',
    '    payload: m.Batch, // } hidden: [bool]',
    '    valid: [bool], note',
    '}',
    'read(xs: [float], flags: [ bool ]): result[[float], lib.Error] => ok(xs)',
    'keep(xs: [bool]): [bool] => xs',
    'print(Batch { ids: [int], enabled: [bool] }, "[float]") // flag: [bool]',
    'print({values:[float]}, result[[int], string], xs[bool])'
  ].join('\n');
  assert.deepEqual(tokens(source, 'entity.name.type'), ['Batch', 'Response']);
  assert.deepEqual(tokens(source, 'variable.other.property'),
    ['ids', 'labels', 'celsius', 'enabled', 'payload', 'valid', 'note']);
  assert.deepEqual(tokens(source, 'variable.parameter'), ['xs', 'flags', 'xs']);
  assert.deepEqual(tokens(source, 'storage.type'), [
    'type', 'int', 'string', 'float', 'bool', 'type', 'm.Batch', 'bool',
    'float', 'bool', 'result', 'float', 'lib.Error', 'bool', 'bool'
  ]);
});

test('multiline typed parameters stop at calls, comments and new declarations', () => {
  const source = [
    'pub read(',
    '    xs: [float], // ignore flags: [string])',
    '    flags: [bool]',
    '): result[[float], string] => ok(xs)',
    'print(',
    '    { xs: [float], flags: [bool] },',
    '    "[float]", 4.5',
    ')',
    'take(names: [string],',
    '     ids: [int]) => names[ids[0]]',
    'broken(',
    'main() => { print("ok") }'
  ].join('\n');
  assert.deepEqual(tokens(source, 'variable.parameter'), ['xs', 'flags', 'names', 'ids']);
  assert.deepEqual(tokens(source, 'storage.type'), ['float', 'bool', 'result', 'float', 'string', 'string', 'int']);
  assert.deepEqual(tokens(source, 'constant.numeric.float'), ['4.5']);
  assert.ok(tokens(source, 'entity.name.function').includes('main'));
});

test('an incomplete record ends before the next declaration', () => {
  const source = 'type Batch { xs: [float],\nread(xs: [int]): result[[int], string] => ok(xs)';
  assert.deepEqual(tokens(source, 'entity.name.function'), ['read', 'ok']);
  assert.deepEqual(tokens(source, 'variable.parameter'), ['xs']);
  assert.deepEqual(tokens(source, 'storage.type'), ['type', 'float', 'int', 'result', 'int', 'string']);
});

test('an unfinished call does not swallow the next line', () => {
  const source = 'print(\n    "continue"\n)\nmain() => { print(1.25) }';
  assert.deepEqual(tokens(source, 'constant.numeric.float'), ['1.25']);
  assert.deepEqual(tokens(source, 'variable.parameter'), []);
  assert.ok(tokens(source, 'string.quoted.double').includes('continue'));
});

test('loop variables get distinct index and item scopes, including inline and compact headers', () => {
  const source = [
    'loop i, row in rows { loop j,x in row.tags { print(i,j) } }',
    'loop _2 , ch_1 in "loop a, b in xs" {}',
    'loop x in values { print(x) } // loop fake, y in xs',
    'loop i, item into xs {}', 'let in = 1', 'myloop i,x in values {}'
  ].join('\n');
  assert.deepEqual(tokens(source, 'variable.other.loop.index'), ['i', 'j', '_2']);
  assert.deepEqual(tokens(source, 'variable.other.loop.item'), ['row', 'x', 'ch_1', 'x']);
});

test('dictionary keys and values keep distinct scopes beside get_or and nested pairs', () => {
  const source = 'loop sku, total in counts { loop k,v in total { print(k, v) } }\n' +
    'print(dict.get_or(counts, "loop ignored, name in counts", 0)) // loop a, b in data';
  assert.deepEqual(tokens(source, 'variable.other.loop.index'), ['sku', 'k']);
  assert.deepEqual(tokens(source, 'variable.other.loop.item'), ['total', 'v']);
});

test('Gora snippets have unique prefixes and a final tab stop', () => {
  const [contribution] = manifest.contributes.snippets;
  assert.equal(contribution.language, 'gora');
  const snippets = Object.values(require('../' + contribution.path));
  assert.deepEqual(snippets.map(s => s.prefix).sort(),
    ['grbatch', 'grcolumn', 'grdefault', 'grdict', 'grfield', 'grfn', 'grjson', 'grloop', 'grloopi', 'grpair', 'grrow']);
  for (const snippet of snippets) assert.ok(snippet.body.at(-1).endsWith('$0'));
});

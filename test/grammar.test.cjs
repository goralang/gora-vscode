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
  assert.deepEqual(tokens('f(a: [float], b: [[int]], c: [stringer]) => a', 'storage.type'), []);
});

test('an unfinished call does not swallow the next line', () => {
  const source = 'print(\n    "continue"\n)\nmain() => { print(1.25) }';
  assert.deepEqual(tokens(source, 'constant.numeric.float'), ['1.25']);
  assert.deepEqual(tokens(source, 'variable.parameter'), []);
  assert.ok(tokens(source, 'string.quoted.double').includes('continue'));
});

test('Gora snippets have unique prefixes and a final tab stop', () => {
  const [contribution] = manifest.contributes.snippets;
  assert.equal(contribution.language, 'gora');
  const snippets = Object.values(require('../' + contribution.path));
  assert.deepEqual(snippets.map(s => s.prefix).sort(), ['grfn', 'grjson', 'grloop']);
  for (const snippet of snippets) assert.ok(snippet.body.at(-1).endsWith('$0'));
});

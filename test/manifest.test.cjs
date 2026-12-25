const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../package.json');
const defaults = require('../package.nls.json');
const chinese = require('../package.nls.zh-cn.json');
const grammar = require('../syntaxes/gora.tmLanguage.json');

test('command and setting labels resolve in both shipped locales', () => {
  const keys = [...JSON.stringify(manifest).matchAll(/"%([^%"]+)%"/g)].map(match => match[1]);
  assert.ok(keys.length);
  for (const labels of [defaults, chinese]) {
    assert.deepEqual(Object.keys(labels).sort(), [...keys].sort());
    for (const key of keys) assert.ok(labels[key].trim(), key);
  }
  const { commands, menus, configuration } = manifest.contributes;
  for (const item of Object.values(menus).flat()) {
    assert.ok(commands.some(c => c.command === item.command), item.command);
  }
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported, false);
  for (const setting of ['compilerPath', 'serverPath', 'serverArgs', 'languageServer']) {
    assert.equal(configuration.properties['gora.' + setting].scope, 'machine');
  }
});

test('Run Gora File is available from trusted source menus without an active editor in Explorer', () => {
  const { commands, menus } = manifest.contributes;
  const id = 'gora.runFile';
  assert.equal(commands.find(c => c.command === id).enablement, 'isWorkspaceTrusted');
  assert.equal(chinese['gora.runFile.title'], '运行 Gora 文件');
  for (const name of ['editor/context', 'editor/title/context', 'explorer/context', 'commandPalette']) {
    const menu = menus[name].find(item => item.command === id);
    const clauses = menu.when.split(' && ');
    for (const clause of ['isWorkspaceTrusted', 'resourceScheme == file', 'resourceExtname == .gr']) {
      assert.ok(clauses.includes(clause), name);
    }
    const fromEditor = name === 'editor/context' || name === 'commandPalette';
    assert.equal(clauses.includes('editorLangId == gora'), fromEditor);
    if (name === 'explorer/context') {
      assert.ok(clauses.includes('!explorerResourceIsFolder'));
      assert.ok(clauses.includes('!listMultiSelection'));
    }
  }
  assert.ok(menus['editor/title'].some(c => c.command === 'gora.run'));
});

test('grammar matches route declarations without coloring identifiers as methods', () => {
  const route = grammar.patterns.find(pattern => pattern.name === 'keyword.control.route.gora');
  const match = new RegExp(route.match);
  assert.match('GET "/hello" => {', match);
  assert.match('POST "/a"', match);
  assert.doesNotMatch('let POST = "x"', match);
  assert.doesNotMatch('TARGET "/a"', match);
});

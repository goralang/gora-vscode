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
  const withInput = 'gora.runFileWithInput';
  assert.equal(commands.find(c => c.command === id).enablement, 'isWorkspaceTrusted');
  assert.equal(commands.find(c => c.command === withInput).enablement, 'isWorkspaceTrusted');
  assert.equal(chinese['gora.runFile.title'], '运行 Gora 文件');
  assert.match(chinese[withInput + '.title'], /输入文件/);
  for (const name of ['editor/context', 'editor/title/context', 'explorer/context', 'commandPalette']) {
    const menu = menus[name].find(item => item.command === id);
    const input = menus[name].find(item => item.command === withInput);
    assert.equal(input.when, menu.when);
    if (name !== 'commandPalette') assert.equal(input.group, '1_run@2');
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

test('rerunning from the active input is local, trusted and scoped to that editor', () => {
  const { commands, menus } = manifest.contributes;
  const id = 'gora.runFromInput';
  assert.equal(commands.find(c => c.command === id).enablement, 'isWorkspaceTrusted');
  assert.equal(defaults[id + '.title'], 'Rerun Gora with This Input');
  assert.equal(chinese[id + '.title'], '用此输入文件重新运行 Gora');
  assert.deepEqual(Object.keys(menus).filter(m => menus[m].some(c => c.command === id)).sort(),
    ['commandPalette', 'editor/context']);
  for (const name of ['commandPalette', 'editor/context']) {
    const item = menus[name].find(c => c.command === id);
    assert.equal(item.when, 'isWorkspaceTrusted && resourceScheme == file && gora.activeInput');
    if (name === 'editor/context') assert.equal(item.group, '1_run@6');
  }
});

test('repeat input menus are restricted to the exact local sources with a selection', () => {
  const { commands, menus } = manifest.contributes;
  const id = 'gora.runFileWithLastInput';
  assert.equal(commands.find(c => c.command === id).enablement, 'isWorkspaceTrusted');
  assert.match(chinese[id + '.title'], /上次的输入文件/);
  for (const name of ['editor/context', 'editor/title/context', 'explorer/context', 'commandPalette']) {
    const previous = menus[name].find(c => c.command === id);
    const select = menus[name].find(c => c.command === 'gora.runFileWithInput');
    assert.equal(previous.when, select.when + ' && resourcePath in gora.inputSources');
    if (name !== 'commandPalette') {
      assert.equal(previous.group, '1_run@3');
      assert.equal(menus[name].find(c => c.command === 'gora.runTestFile').group, '1_run@5');
    }
  }
});

test('open follows the selected source, forget is only in the command palette', () => {
  const { commands, menus } = manifest.contributes;
  const open = 'gora.openLastInput';
  const forget = 'gora.forgetLastInput';
  for (const id of [open, forget]) {
    assert.equal(commands.find(c => c.command === id).enablement, 'isWorkspaceTrusted');
    assert.match(chinese[id + '.title'], /上次的输入文件/);
  }
  for (const name of ['editor/context', 'editor/title/context', 'explorer/context', 'commandPalette']) {
    const item = menus[name].find(c => c.command === open);
    const repeat = menus[name].find(c => c.command === 'gora.runFileWithLastInput');
    assert.equal(item.when, repeat.when);
    const clear = menus[name].find(c => c.command === forget);
    if (name === 'commandPalette') assert.equal(clear.when, repeat.when);
    else {
      assert.equal(item.group, '1_run@4');
      assert.equal(clear, undefined);
    }
  }
});

test('saved Gora tests activate Test Explorer and receive a separate trusted context action', () => {
  assert.ok(manifest.activationEvents.includes('workspaceContains:**/*_test.gr'));
  assert.ok(manifest.categories.includes('Testing'));
  assert.equal(manifest.capabilities.virtualWorkspaces.supported, false);
  const { commands, menus, configuration } = manifest.contributes;
  for (const command of ['gora.runTestFile', 'gora.refreshTests']) {
    assert.equal(commands.find(c => c.command === command).enablement, 'isWorkspaceTrusted');
    assert.ok(menus.commandPalette.find(c => c.command === command).when.includes('isWorkspaceTrusted'));
  }
  for (const menu of ['editor/context', 'editor/title/context', 'explorer/context', 'commandPalette']) {
    const selected = menus[menu].find(m => m.command === 'gora.runTestFile');
    const generic = menus[menu].find(m => m.command === 'gora.runFile');
    assert.equal(selected.when, generic.when + ' && resourceFilename =~ /_test\\.gr$/');
  }
  assert.equal(chinese['gora.runTestFile.title'], '运行文件中的测试');
  assert.equal(configuration.properties['gora.testExplorer'].default, true);
  const timeout = configuration.properties['gora.testTimeout'];
  assert.deepEqual([timeout.type, timeout.minimum, timeout.maximum, timeout.default], ['integer', 0, 86400000, 0]);
});

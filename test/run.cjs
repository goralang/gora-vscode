// Run against a locally installed editor with a new, disposable profile per transport.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const root = process.env.GORA_EXTENSION_PATH || path.resolve(__dirname, '..');
const { GORAC, VSCODE_EXECUTABLE } = process.env;
assert(GORAC && path.isAbsolute(GORAC), 'Set GORAC to the absolute path of gorac 2.2+');
const modes = ['cli', 'lsp', 'gorac-lsp', 'native', 'project', 'fallback', 'run-file', 'input-file', 'test-file'];
const version = execFileSync(GORAC, ['version'], { encoding: 'utf8' });
const sdk = /^gorac v(\d+)\.(\d+)\./.exec(version);
assert(sdk && (+sdk[1] > 2 || (+sdk[1] === 2 && +sdk[2] >= 2)), version);
if (+sdk[1] > 2 || +sdk[2] >= 3) modes.push('features');
if (+sdk[1] > 2 || +sdk[2] >= 5) modes.push('testing', 'test-control', 'multi-root');
if (+sdk[1] > 2 || +sdk[2] >= 6) modes.push('columns');
if (+sdk[1] > 2 || +sdk[2] >= 7) modes.push('rows');
if (+sdk[1] > 2 || +sdk[2] >= 8) modes.push('inventory', 'inventory-lsp');
if (+sdk[1] > 2 || +sdk[2] >= 9) modes.push('receiving', 'receiving-lsp');
for (const mode of process.argv.slice(2)) assert.ok(modes.includes(mode), 'Unsupported scenario: ' + mode);
for (const mode of modes) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(mode)) continue;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gora-test-'));
  try {
    const workspace = path.join(dir, '测试 project');
    const profile = path.join(dir, 'profile');
    fs.mkdirSync(workspace);
    let target = workspace;
    if (['project', 'test-file', 'testing', 'test-control', 'multi-root'].includes(mode)) {
      execFileSync(GORAC, ['init', 'demo'], {cwd: workspace});
      execFileSync(GORAC, ['work', 'init', 'demo'], {cwd: workspace});
      if (mode !== 'project') require('./testing.cjs').setup(workspace, mode);
      if (mode === 'multi-root') {
        const other = path.join(dir, 'second');
        fs.mkdirSync(other);
        execFileSync(GORAC, ['init', 'demo'], {cwd: other});
        require('./testing.cjs').setup(other, mode);
        target = path.join(dir, 'two.code-workspace');
        fs.writeFileSync(target, JSON.stringify({ folders: [{ path: workspace }, { path: other }] }));
      }
    } else {
      fs.writeFileSync(path.join(workspace, 'main.gr'), 'main()=>{print("😀") print(bad)}');
    }
    fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
    fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
      'gora.compilerPath': GORAC,
      ...(mode === 'cli' ? { 'gora.languageServer': 'cli', 'gora.entry': 'main.gr' } : {}),
      ...(mode === 'run-file' ? { 'gora.entry': 'main.gr' } : {}),
      ...(mode === 'input-file' ? { 'gora.entry': 'main.gr', 'files.simpleDialog.enable': true } : {}),
      ...(['inventory', 'receiving'].includes(mode) ? { 'files.simpleDialog.enable': true } : {}),
      'gora.warnTypes': true, 'testing.saveBeforeTest': false,
      ...(mode === 'fallback' ? {
        'gora.serverPath': path.join(dir, 'not-installed')
      } : ['gorac-lsp', 'inventory-lsp', 'receiving-lsp'].includes(mode) ? {
        'gora.serverPath': GORAC, 'gora.serverArgs': ['--lang=zh', 'lsp', '--stdio', '--warn-types']
      } : mode === 'lsp' ? {
        'gora.serverPath': process.execPath, 'gora.serverArgs': [path.join(__dirname, 'server.cjs')]
      } : {})
    }));
    const result = spawnSync(VSCODE_EXECUTABLE || 'code', [
      '--disable-extensions', '--disable-workspace-trust', '--disable-gpu', '--skip-welcome', '--skip-release-notes',
      '--user-data-dir=' + profile, '--extensions-dir=' + path.join(dir, 'extensions'),
      '--extensionDevelopmentPath=' + root, '--extensionTestsPath=' + path.join(__dirname, 'editor.cjs'),
      target
    ], { stdio: 'inherit', timeout: 90000, env: { ...process.env, GORA_TEST: mode } });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
    assert.equal(fs.readFileSync(path.join(workspace, 'passed'), 'utf8'), mode);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

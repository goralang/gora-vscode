// Run against a locally installed editor with a new, disposable profile per transport.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

const root = process.env.GORA_EXTENSION_PATH || path.resolve(__dirname, '..');
const { GORAC, VSCODE_EXECUTABLE } = process.env;
assert(GORAC && path.isAbsolute(GORAC), 'Set GORAC to the absolute path of gorac 2.2+');
const modes = ['cli', 'lsp', 'gorac-lsp', 'native', 'project', 'fallback', 'run-file'];
const version = execFileSync(GORAC, ['version'], { encoding: 'utf8' });
const sdk = /^gorac v(\d+)\.(\d+)\./.exec(version);
assert(sdk && (+sdk[1] > 2 || (+sdk[1] === 2 && +sdk[2] >= 2)), version);
if (+sdk[1] > 2 || +sdk[2] >= 3) modes.push('features');
for (const mode of modes) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(mode)) continue;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gora-test-'));
  try {
    const workspace = path.join(dir, '测试 project');
    const profile = path.join(dir, 'profile');
    fs.mkdirSync(workspace);
    if (mode === 'project') {
      execFileSync(GORAC, ['init', 'demo'], {cwd: workspace});
      execFileSync(GORAC, ['work', 'init', 'demo'], {cwd: workspace});
    } else {
      fs.writeFileSync(path.join(workspace, 'main.gr'), 'main()=>{print("😀") print(bad)}');
    }
    fs.mkdirSync(path.join(profile, 'User'), { recursive: true });
    fs.writeFileSync(path.join(profile, 'User/settings.json'), JSON.stringify({
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
      'gora.compilerPath': GORAC,
      ...(mode === 'cli' ? { 'gora.languageServer': 'cli', 'gora.entry': 'main.gr' } : {}),
      ...(mode === 'run-file' ? { 'gora.entry': 'main.gr' } : {}),
      'gora.warnTypes': true,
      ...(mode === 'fallback' ? {
        'gora.serverPath': path.join(dir, 'not-installed')
      } : mode === 'gorac-lsp' ? {
        'gora.serverPath': GORAC, 'gora.serverArgs': ['--lang=zh', 'lsp', '--stdio', '--warn-types']
      } : mode === 'lsp' ? {
        'gora.serverPath': process.execPath, 'gora.serverArgs': [path.join(__dirname, 'server.cjs')]
      } : {})
    }));
    const result = spawnSync(VSCODE_EXECUTABLE || 'code', [
      '--disable-extensions', '--disable-workspace-trust', '--disable-gpu', '--skip-welcome', '--skip-release-notes',
      '--user-data-dir=' + profile, '--extensions-dir=' + path.join(dir, 'extensions'),
      '--extensionDevelopmentPath=' + root, '--extensionTestsPath=' + path.join(__dirname, 'editor.cjs'),
      workspace
    ], { stdio: 'inherit', timeout: 90000, env: { ...process.env, GORA_TEST: mode } });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
    assert.equal(fs.readFileSync(path.join(workspace, 'passed'), 'utf8'), mode);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

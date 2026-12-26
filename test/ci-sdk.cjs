// CI only. Pin each SDK archive independently of the remote checksum file.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const digests = {
  linux: '2706ea021835e16857dfd4acecffc83f84651ac68a190b4db237c99b936d2e89',
  darwin: 'c58a3cf0876df0218da9e0c2e04e176433f95b85daa5274a0c6ca3449425cb63',
  win32: 'ea38421dde79c21e0ac92613aa9cc8284f9f2ce705972820c1dfa16fe8ae466a'
};
assert.equal(process.arch, 'x64');
const win = process.platform === 'win32';
const version = 'v2.7.0';
const name = 'gorac_' + version + '_' + (win ? 'windows' : process.platform) + '_amd64.' + (win ? 'zip' : 'tar.gz');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gora-ci-'));
try {
  const url = 'https://github.com/goralang/Gora/releases/download/' + version + '/' + name;
  const file = path.join(dir, name);
  execFileSync('curl', ['-qfsSL', '--proto', '=https', '--retry', '3', '--max-time', '90', '-o', file, url]);
  assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), digests[process.platform]);
  const tar = win ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  execFileSync(tar, ['-xf', file, '-C', dir]);
  const GORAC = path.join(dir, win ? 'gorac.exe' : 'gorac');
  assert.ok(execFileSync(GORAC, ['version'], { encoding: 'utf8' }).startsWith('gorac ' + version + ' '));
  execFileSync(process.execPath, [path.join(__dirname, 'sdk.cjs')], {
    stdio: 'inherit', env: { ...process.env, GORAC }
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}

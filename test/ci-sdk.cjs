// CI only. Pin each SDK archive independently of the remote checksum file.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const digests = {
  linux: 'd580fccb5bcb971a928add3e23be10a7fda54aca7ab7e15d5d31744f890bc629',
  darwin: '3bd2703006274b93e863116786895af4d08cf79571a1d09ea384cfd028958d92',
  win32: 'c2f3687933867508d6eda33204aa004bc888652043410261d1f06105e206cc3c'
};
assert.equal(process.arch, 'x64');
const win = process.platform === 'win32';
const version = 'v2.6.0';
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

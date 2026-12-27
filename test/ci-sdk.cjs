// CI only. Pin each SDK archive independently of the remote checksum file.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const digests = {
  linux: '33f996b9a5a898b86b39b4396966cea07a45a33bc00c9454c1064d925192f76f',
  darwin: 'ed743e3b45888e0fc3a327c44309a1fb06e094ec1714ccc6ac07ae988c75169e',
  win32: '5b0136aab65796868103dc91ad7965bdff6df48b418cd17d553c806d56f4529d'
};
assert.equal(process.arch, 'x64');
const win = process.platform === 'win32';
const version = 'v2.9.0';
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

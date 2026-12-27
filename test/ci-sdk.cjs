// CI only. Pin each SDK archive independently of the remote checksum file.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const digests = {
  linux: 'b64d69f54d3907559c177243f89c9f9a1102385df036bf0884e8ab4cdb14d28e',
  darwin: 'ee82cdfe10f798c251175e901e88281b124b9de694c3ef8bb028db5f6cc0e373',
  win32: 'cb292a2d66e3c058154464d89960357d49432f4a0f194bcd5670b4d7c5247fda'
};
assert.equal(process.arch, 'x64');
const win = process.platform === 'win32';
const version = 'v2.8.0';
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
